// Runs with cwd = dashboard/ (set in ecosystem.config.js) so process.cwd() paths match lib files.
import { pollWaterReportEmails } from '../dashboard/lib/gmail'
import { insertWF1Batch, wf1GmailIdExists } from '../dashboard/lib/db'
import { parseWaterReportExcel, parseWaterReportText } from '../dashboard/lib/wf1-parser'
import { updateWF1Status } from '../dashboard/lib/poller-status'
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'

export async function runWF1Poll(force = false): Promise<{ ingested: number; error: string | null }> {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.ANTHROPIC_API_KEY) {
    return { ingested: 0, error: null }
  }

  const tokensPath = path.join(process.cwd(), 'data', 'google-tokens.json')
  if (!fs.existsSync(tokensPath)) return { ingested: 0, error: null }

  let ingested = 0
  try {
    const messages = await pollWaterReportEmails(force)
    if (messages.length === 0) {
      updateWF1Status(0, null)
      return { ingested: 0, error: null }
    }
    console.log(`[poller/wf1] Found ${messages.length} water report email(s)`)

    for (const msg of messages) {
      if (wf1GmailIdExists(msg.gmailId)) continue

      const excelAttachments = msg.attachments.filter(
        (a) => a.filename.endsWith('.xlsx') || a.filename.endsWith('.xlsm') || a.filename.endsWith('.xls')
      )

      if (excelAttachments.length > 0) {
        for (let i = 0; i < excelAttachments.length; i++) {
          const att = excelAttachments[i]
          const containers = parseWaterReportExcel(att.data)
          if (containers.length === 0) {
            console.log(`[poller/wf1] No containers in ${att.filename} — skipping`)
            continue
          }
          insertWF1Batch({
            id: randomUUID(),
            status: 'pending_review',
            receivedAt: msg.receivedAt,
            sender: msg.sender,
            subject: `${msg.subject} — ${att.filename}`,
            // Only first batch carries gmailId to prevent re-processing on next poll
            gmailId: i === 0 ? msg.gmailId : undefined,
            sourceFormat: 'excel',
            containers,
          })
          console.log(`[poller/wf1] Stored batch — ${containers.length} containers from "${att.filename}"`)
          ingested++
        }
      } else if (msg.body) {
        const containers = parseWaterReportText(msg.body)
        if (containers.length === 0) {
          console.log(`[poller/wf1] No containers parsed from "${msg.subject}" — skipping`)
          continue
        }
        insertWF1Batch({
          id: randomUUID(),
          status: 'pending_review',
          receivedAt: msg.receivedAt,
          sender: msg.sender,
          subject: msg.subject,
          gmailId: msg.gmailId,
          sourceFormat: 'text',
          containers,
        })
        console.log(`[poller/wf1] Stored batch — ${containers.length} containers from body`)
        ingested++
      }
    }
    updateWF1Status(ingested, null)
    return { ingested, error: null }
  } catch (err) {
    const error = String(err)
    console.error('[poller/wf1] Error during WF1 poll:', err)
    updateWF1Status(0, error)
    return { ingested: 0, error }
  }
}
