/**
 * Re-fetches Gmail xlsm attachments for existing WF1 batches and backfills
 * vessel and fwBl fields that were missing before the session 16/17 parser update.
 *
 * Run from /opt/arl-trans/dashboard:
 *   node scripts/reparse-vessel-fwbl.mjs
 */

import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const { google } = require('googleapis')
const fs = require('fs')
const XLSX = require('xlsx')
const Database = require('better-sqlite3')
const dotenv = require('dotenv')

dotenv.config({ path: '.env.local' })

const TOKENS_PATH = 'data/google-tokens.json'
const COOKIE = 'arl-session=0f694fc3267fd0e17454bbe6dd6b4e163a41519495539195fd1567b476a15d75'

function getAuth() {
  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    'http://localhost:3002/api/auth/gmail/callback'
  )
  oauth2.setCredentials(JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8')))
  oauth2.on('tokens', (newTokens) => {
    const existing = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'))
    fs.writeFileSync(TOKENS_PATH, JSON.stringify({ ...existing, ...newTokens }, null, 2))
  })
  return oauth2
}

function str(v) {
  if (v == null || v === '') return ''
  return String(v).trim()
}

function collectParts(payload, results = []) {
  const filename = payload.filename ?? ''
  if (filename && (filename.endsWith('.xlsx') || filename.endsWith('.xlsm') || filename.endsWith('.xls'))) {
    results.push(payload)
  }
  if (payload.parts) {
    for (const child of payload.parts) collectParts(child, results)
  }
  return results
}

async function fetchXlsxAttachments(gmail, messageId) {
  const full = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' })
  const payload = full.data.payload
  if (!payload) return []

  const xlsParts = collectParts(payload)
  const attachments = []

  for (const part of xlsParts) {
    const body = part.body
    let data
    if (body?.attachmentId) {
      const attRes = await gmail.users.messages.attachments.get({
        userId: 'me', messageId, id: body.attachmentId,
      })
      data = Buffer.from(attRes.data.data ?? '', 'base64url')
    } else if (body?.data) {
      data = Buffer.from(body.data, 'base64url')
    } else {
      continue
    }
    attachments.push({ filename: part.filename, data })
  }

  return attachments
}

// Returns map of containerNumber -> { vessel, fwBl, terminal }
function parseAttachment(xlsxData, filename) {
  const wb = XLSX.read(xlsxData, { type: 'buffer', cellDates: true })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
  const result = {}

  // Format detection: same logic as wf1-parser.ts
  if (rows[0] && str(rows[0][3]) === 'Container') {
    // Format A: AMERCARE xlsx — vessel not available in this format
    console.log(`    Format A (AMERCARE) — no vessel field, extracting fwBl only`)
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i]
      const cn = str(row[3])
      if (!cn || !/^[A-Z]{4}\d{7}$/.test(cn)) continue
      result[cn] = {
        vessel: '',
        fwBl: str(row[6]),                           // Col G: SSL BL
        terminal: str(row[7]),                         // Col H
      }
    }
  } else if (rows[4] && str(rows[4][6]) === 'Container') {
    // Format B: ACR xlsm — vessel available at col 12
    console.log(`    Format B (ACR xlsm) — extracting vessel + fwBl`)
    for (let i = 5; i < rows.length; i++) {
      const row = rows[i]
      const cn = str(row[6])
      if (!cn || !/^[A-Z]{4}\d{7}$/.test(cn)) continue
      result[cn] = {
        vessel: str(row[12]),                          // Col M: Trunk Vessel
        fwBl: str(row[25]),                            // Col Z: FW-BL
        terminal: str(row[27]),                         // Col AB: Terminal
      }
    }
  } else {
    console.log(`    Unknown format for ${filename} — skipping`)
  }

  return result
}

async function main() {
  const auth = getAuth()
  const gmail = google.gmail({ version: 'v1', auth })
  const db = new Database('data/arl.db')

  const batches = db.prepare(
    "SELECT id, gmail_id, source_format, containers FROM water_report_batches WHERE source_format = 'excel' ORDER BY rowid ASC"
  ).all()

  console.log(`\nFound ${batches.length} excel batches\n`)

  const toResync = []

  for (const batch of batches) {
    const containers = JSON.parse(batch.containers)

    // Check if vessel is already populated for a Format B batch
    const hasVessel = containers.some(c => c.vessel && c.vessel.length > 0)
    const hasFwBl   = containers.every(c => c.fwBl  && c.fwBl.length  > 0)
    if (hasVessel && hasFwBl) {
      console.log(`Batch ${batch.id.slice(0, 8)}: already complete, skipping`)
      continue
    }

    console.log(`Batch ${batch.id.slice(0, 8)}: fetching Gmail ${batch.gmail_id}...`)

    let attachments
    try {
      attachments = await fetchXlsxAttachments(gmail, batch.gmail_id)
    } catch (e) {
      console.log(`  Gmail fetch failed: ${e.message}`)
      continue
    }

    if (attachments.length === 0) {
      console.log(`  No xlsx attachments found — skipping`)
      continue
    }

    // For multi-attachment emails, find the attachment whose containers overlap most with this batch
    const batchContainerSet = new Set(containers.map(c => c.containerNumber))
    let bestMap = {}
    let bestOverlap = -1

    for (const att of attachments) {
      console.log(`  Trying: ${att.filename}`)
      const map = parseAttachment(att.data, att.filename)
      const overlap = Object.keys(map).filter(cn => batchContainerSet.has(cn)).length
      console.log(`    ${Object.keys(map).length} containers parsed, ${overlap} match this batch`)
      if (overlap > bestOverlap) {
        bestOverlap = overlap
        bestMap = map
      }
    }

    if (bestOverlap === 0) {
      console.log(`  No overlap with batch containers — skipping`)
      continue
    }

    let updated = 0
    for (const c of containers) {
      const fields = bestMap[c.containerNumber]
      if (!fields) continue
      let changed = false
      if (fields.vessel && !c.vessel) { c.vessel = fields.vessel; changed = true }
      if (fields.fwBl   && !c.fwBl)  { c.fwBl   = fields.fwBl;   changed = true }
      if (fields.terminal)            { c.terminal = fields.terminal }  // always update (terminal fix)
      if (changed) updated++
    }

    db.prepare('UPDATE water_report_batches SET containers = ? WHERE id = ?')
      .run(JSON.stringify(containers), batch.id)
    console.log(`  Updated ${updated} containers with vessel/fwBl`)
    toResync.push(batch.id)
  }

  db.close()
  console.log('')

  if (toResync.length === 0) {
    console.log('No batches needed re-syncing.')
    return
  }

  console.log(`Re-syncing ${toResync.length} batches to Sheets...`)

  for (const id of toResync) {
    try {
      const res = await fetch(`http://localhost:3002/api/wf1-resync/${id}`, {
        method: 'POST',
        headers: { Cookie: COOKIE },
      })
      const data = await res.json()
      const lbUpd = data.loadBoard?.updated ?? '?'
      const mlUpd = data.masterList?.updated ?? '?'
      const errs  = data.errors?.length ? ` ERRORS: ${data.errors.join(', ')}` : ''
      console.log(`  ${id.slice(0, 8)}: LB updated=${lbUpd} ML updated=${mlUpd}${errs}`)
    } catch (e) {
      console.error(`  Resync failed for ${id.slice(0, 8)}: ${e.message}`)
    }
  }

  console.log('\nAll done.')
}

main().catch(e => { console.error('Fatal:', e.message, e.stack); process.exit(1) })
