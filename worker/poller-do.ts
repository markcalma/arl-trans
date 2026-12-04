// Runs with cwd = dashboard/ (set in ecosystem.config.js) so process.cwd() paths match lib files.
import { pollNewDOs } from '../dashboard/lib/gmail'
import { parseAllDOsFromPdf } from '../dashboard/lib/claude'
import { insertDOOrder, gmailIdExists } from '../dashboard/lib/db'
import { parseUSFDeliveryOrderExcel } from '../dashboard/lib/excel-do-parser'
import { updateWFDOStatus } from '../dashboard/lib/poller-status'
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'

const PDF_DIR = path.join(process.cwd(), 'data', 'pdfs')

function normalizeContainer(s: string | undefined): string {
  return (s ?? '').replace(/\s+/g, '').toUpperCase()
}

export async function runDoPoll(force = false): Promise<{ ingested: number; error: string | null }> {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.ANTHROPIC_API_KEY) {
    return { ingested: 0, error: null }
  }

  const tokensPath = path.join(process.cwd(), 'data', 'google-tokens.json')
  if (!fs.existsSync(tokensPath)) return { ingested: 0, error: null }

  let ingested = 0
  try {
    const messages = await pollNewDOs(force)
    if (messages.length === 0) {
      updateWFDOStatus(0, null)
      return { ingested: 0, error: null }
    }
    console.log(`[poller] Found ${messages.length} new DO email(s)`)

    if (!fs.existsSync(PDF_DIR)) fs.mkdirSync(PDF_DIR, { recursive: true })

    for (const msg of messages) {
      if (gmailIdExists(msg.gmailId)) continue

      const pdfAttachment = msg.attachments.find(
        (a) => a.mimeType === 'application/pdf' && !/ pac[. ]/i.test(a.filename) && !/ pl[. ]/i.test(a.filename)
      )
      const xlsxAttachment = msg.attachments.find(
        (a) => a.filename.endsWith('.xlsx') || a.filename.endsWith('.xls')
      )

      if (xlsxAttachment && !pdfAttachment) {
        const parsed = parseUSFDeliveryOrderExcel(xlsxAttachment.data)
        const id = randomUUID()
        const excelContainer = normalizeContainer(parsed.containerNumber)
        console.log(`[poller] Parsed Excel DO from ${msg.sender} (container: ${excelContainer || 'unknown'})`)
        insertDOOrder({
          id,
          status: 'pending_redaction',
          receivedAt: msg.receivedAt,
          sender: msg.sender,
          subject: msg.subject,
          gmailId: msg.gmailId,
          pdfPath: undefined,
          containerNumber: excelContainer,
          masterBL: parsed.masterBL,
          arrivalDate: parsed.arrivalDate,
          consignee: parsed.consignee,
          consigneeAddress: parsed.consigneeAddress,
          cargoDescription: parsed.cargoDescription,
          packages: parsed.packages,
          weightKg: parsed.weightKg,
          weightLb: parsed.weightLb,
          portLocation: parsed.portLocation,
          sealNumber: parsed.sealNumber,
          nvoName: parsed.nvoName,
          customer: parsed.customer ?? '',
          carrierEmail: parsed.carrierEmail,
          carrierNotes: '',
          packingListAttached: parsed.packingListAttached,
          processedAt: new Date().toISOString(),
        })
        console.log(`[poller] Ingested Excel DO ${id} (container: ${parsed.containerNumber || 'unknown'})`)
        ingested++
      } else if (pdfAttachment) {
        const parsedList = await parseAllDOsFromPdf(pdfAttachment.data)
        if (parsedList.length === 0) {
          console.log(`[poller] Claude returned no containers from PDF in "${msg.subject}" — saving as needs_manual_review`)
          const id = randomUUID()
          const pdfPath = path.join(PDF_DIR, `${id}.pdf`)
          fs.writeFileSync(pdfPath, pdfAttachment.data)
          fs.writeFileSync(path.join(PDF_DIR, `${id}.original.pdf`), pdfAttachment.data)
          insertDOOrder({
            id,
            status: 'needs_manual_review',
            receivedAt: msg.receivedAt,
            sender: msg.sender,
            subject: msg.subject,
            gmailId: msg.gmailId,
            pdfPath,
            containerNumber: '',
            masterBL: '',
            arrivalDate: '',
            consignee: '',
            consigneeAddress: '',
            cargoDescription: '',
            packages: '',
            weightKg: '',
            weightLb: '',
            portLocation: '',
            sealNumber: '',
            nvoName: '',
            customer: '',
            carrierEmail: '',
            carrierNotes: '',
            packingListAttached: false,
            processedAt: new Date().toISOString(),
          })
          console.log(`[poller] Saved stub DO ${id} for manual review`)
          continue
        }

        // Expand entries where Claude concatenated multiple container numbers (e.g. "CONT1,CONT2")
        const expandedList: typeof parsedList = []
        for (const p of parsedList) {
          const parts = normalizeContainer(p.containerNumber).split(',').filter(Boolean)
          if (parts.length <= 1) {
            expandedList.push(p)
          } else {
            for (const part of parts) expandedList.push({ ...p, containerNumber: part })
          }
        }

        for (let i = 0; i < expandedList.length; i++) {
          const parsed = expandedList[i]
          const id = randomUUID()
          const pdfPath = path.join(PDF_DIR, `${id}.pdf`)
          fs.writeFileSync(pdfPath, pdfAttachment.data)
          fs.writeFileSync(path.join(PDF_DIR, `${id}.original.pdf`), pdfAttachment.data)
          insertDOOrder({
            id,
            status: parsed.confidence === 'low' ? 'needs_manual_review' : 'pending_redaction',
            receivedAt: msg.receivedAt,
            sender: msg.sender,
            subject: msg.subject,
            gmailId: i === 0 ? msg.gmailId : undefined,
            pdfPath,
            containerNumber: normalizeContainer(parsed.containerNumber),
            masterBL: parsed.masterBL,
            arrivalDate: parsed.arrivalDate,
            consignee: parsed.consignee,
            consigneeAddress: parsed.consigneeAddress,
            cargoDescription: parsed.cargoDescription,
            packages: parsed.packages,
            weightKg: parsed.weightKg,
            weightLb: parsed.weightLb,
            portLocation: parsed.portLocation,
            sealNumber: parsed.sealNumber,
            nvoName: parsed.nvoName,
            customer: parsed.customer ?? '',
            carrierEmail: parsed.carrierEmail,
            carrierNotes: '',
            packingListAttached: parsed.packingListAttached,
            processedAt: new Date().toISOString(),
          })
          console.log(`[poller] Ingested DO ${id} (container: ${parsed.containerNumber || 'unknown'})`)
          ingested++
        }

        if (expandedList.length > 1) {
          console.log(`[poller] Created ${expandedList.length} DO records from merged PDF in "${msg.subject}"`)
        }
      }
    }
    updateWFDOStatus(ingested, null)
    return { ingested, error: null }
  } catch (err) {
    const error = String(err)
    console.error('[poller] Error during WF-DO poll:', err)
    updateWFDOStatus(0, error)
    return { ingested: 0, error }
  }
}
