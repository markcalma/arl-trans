/**
 * Resyncs all approved WF1 ACR batches to the Load Board.
 * Calls Google Sheets API directly (bypasses HTTP auth middleware).
 * Run after the blank-carrier fix to restore carrier/vessel data.
 */
import Database from 'better-sqlite3'
import { google } from 'googleapis'
import fs from 'fs'

const DB_PATH = 'data/arl.db'
const TOKENS_PATH = 'data/google-tokens.json'
const LOAD_BOARD_ID = process.env.GOOGLE_SHEET_ID_LOADBOARD

if (!LOAD_BOARD_ID) { console.error('GOOGLE_SHEET_ID_LOADBOARD not set'); process.exit(1) }

// ---- Auth ----
const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'))
const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET)
auth.setCredentials(tokens)
const sheets = google.sheets({ version: 'v4', auth })

// ---- Helpers ----
function chunk(arr, size) {
  const out = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

async function getSheetGids() {
  const res = await sheets.spreadsheets.get({ spreadsheetId: LOAD_BOARD_ID, fields: 'sheets.properties' })
  const map = new Map()
  for (const s of res.data.sheets ?? []) {
    map.set(s.properties.title, s.properties.sheetId)
  }
  return map
}

async function readColumnIndex(tab, col) {
  const map = new Map()
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId: LOAD_BOARD_ID, range: `'${tab}'!${col}:${col}` })
    const values = res.data.values ?? []
    for (let i = 0; i < values.length; i++) {
      const v = String(values[i]?.[0] ?? '').trim()
      if (v && v.toLowerCase() !== 'container' && v.toLowerCase() !== 'container #') map.set(v, i + 1)
    }
  } catch {}
  return map
}

async function readColumnByRow(tab, col) {
  const map = new Map()
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId: LOAD_BOARD_ID, range: `'${tab}'!${col}:${col}` })
    const values = res.data.values ?? []
    for (let i = 0; i < values.length; i++) {
      const v = String(values[i]?.[0] ?? '').trim()
      if (v) map.set(i + 1, v)
    }
  } catch {}
  return map
}

async function highlightRowsBlue(sheetId, start, end) {
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: LOAD_BOARD_ID,
    requestBody: {
      requests: [{
        repeatCell: {
          range: { sheetId, startRowIndex: start - 1, endRowIndex: end },
          cell: { userEnteredFormat: { backgroundColor: { red: 0.565, green: 0.737, blue: 0.953 } } },
          fields: 'userEnteredFormat.backgroundColor',
        }
      }]
    }
  })
}

function resolveTab(destination) {
  const loc = (destination ?? '').toUpperCase()
  if (loc.includes('VACAVILLE')) return 'VACAVILLE'
  if (loc.includes('CARSON')) return 'CARSON'
  if (loc.includes('STOCKTON')) return 'STOCKTON'
  if (loc.includes('OAKLAND')) return 'OAKLAND (Direct Del Sister Comp)'
  if (loc.includes('EXTON') || loc.includes('PENNSYLVANIA') || /\bPA\b/.test(loc)) return 'Exton / PA'
  if (/\bNY\b|\bNJ\b|NEW\s+YORK|NEW\s+JERSEY/.test(loc)) return 'NEW NY/NJ LANES'
  if (/ONTARIO\s+AMER|ONTARIO.*AMER/.test(loc)) return 'Ontario Amer'
  if (loc.includes('ONTARIO')) return 'New Ontario (California Innovations)'
  return 'Exton / PA'
}

function buildRow(c) {
  const row = new Array(29).fill('')
  row[0]  = c.freeDays != null ? String(c.freeDays) : ''
  row[1]  = c.sslLine || ''
  row[2]  = c.vessel || ''
  row[3]  = c.size || ''
  row[4]  = c.containerNumber || ''
  row[5]  = c.bl || ''
  row[7]  = c.po || ''
  row[9]  = c.eta || ''
  row[10] = c.destination || ''
  row[11] = c.terminal || ''
  row[14] = c.lfd || ''
  row[24] = c.gateFee || ''
  row[28] = c.fwBl || ''
  return row
}

async function upsertTab(tab, containers, gids) {
  const [existingMap, existingEtaMap] = await Promise.all([
    readColumnIndex(tab, 'E'),
    readColumnByRow(tab, 'J'),
  ])

  const updateData = []
  const newRows = []
  const etaChangedRows = []
  let written = 0, updated = 0

  for (const c of containers) {
    const row = buildRow(c)
    const existingRowNum = existingMap.get(c.containerNumber)
    if (existingRowNum) {
      const r = existingRowNum
      const push = (col, val) => { if (val !== '') updateData.push({ range: `'${tab}'!${col}${r}`, values: [[val]] }) }
      push('A', row[0])
      push('B', row[1])
      push('C', row[2])
      push('D', row[3])
      updateData.push({ range: `'${tab}'!E${r}`, values: [[row[4]]] })
      push('F', row[5])
      push('H', row[7])
      push('J', row[9])
      push('K', row[10])
      push('L', row[11])
      push('O', row[14])
      push('Y', row[24])
      push('AC', row[28])
      const prevEta = existingEtaMap.get(existingRowNum) ?? ''
      if (c.eta && c.eta !== prevEta) etaChangedRows.push(existingRowNum)
      updated++
    } else {
      newRows.push(row)
      written++
    }
  }

  if (updateData.length > 0) {
    for (const batch of chunk(updateData, 200)) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: LOAD_BOARD_ID,
        requestBody: { valueInputOption: 'USER_ENTERED', data: batch },
      })
    }
  }
  const sheetGid = gids.get(tab)
  if (etaChangedRows.length > 0 && sheetGid != null) {
    try {
      const requests = etaChangedRows.map(rowNum => ({
        repeatCell: {
          range: { sheetId: sheetGid, startRowIndex: rowNum - 1, endRowIndex: rowNum },
          cell: { userEnteredFormat: { backgroundColor: { red: 0.565, green: 0.737, blue: 0.953 } } },
          fields: 'userEnteredFormat.backgroundColor',
        }
      }))
      await sheets.spreadsheets.batchUpdate({ spreadsheetId: LOAD_BOARD_ID, requestBody: { requests } })
    } catch {}
  }
  if (newRows.length > 0) {
    const appendRes = await sheets.spreadsheets.values.append({
      spreadsheetId: LOAD_BOARD_ID,
      range: `'${tab}'!A:A`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: newRows },
    })
    // highlight new rows blue
    const range = appendRes.data.updates?.updatedRange
    if (range && sheetGid != null) {
      const m = range.match(/(\d+):(\d+)$/)
      if (m) {
        try { await highlightRowsBlue(sheetGid, parseInt(m[1]), parseInt(m[2])) } catch {}
      }
    }
  }

  return { written, updated, etaChanged: etaChangedRows.length }
}

// ---- Main ----
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const db = new Database(DB_PATH)
const batches = db.prepare(
  `SELECT id, source_format, status, received_at, subject, containers FROM water_report_batches
   WHERE status = 'approved' AND source_format IN ('excel', 'text')
   ORDER BY received_at ASC`
).all()

// Skip batches that already succeeded in the previous run
const SKIP = new Set(['b8f17572', '506ba425'])

console.log(`Found ${batches.length} approved ACR/excel batches (skipping ${SKIP.size} already done)`)
const gids = await getSheetGids()

for (const batch of batches) {
  const shortId = batch.id.slice(0, 8)
  if (SKIP.has(shortId)) {
    console.log(`\nSkipping ${shortId} (already done)`)
    continue
  }

  const date = batch.received_at?.slice(0, 10)
  const containers = JSON.parse(batch.containers || '[]')
  console.log(`\nResyncing ${shortId} (${date}) — ${containers.length} containers`)

  // Group by tab
  const byTab = new Map()
  for (const c of containers) {
    const tab = resolveTab(c.destination)
    if (!byTab.has(tab)) byTab.set(tab, [])
    byTab.get(tab).push(c)
  }

  for (const [tab, tabContainers] of byTab) {
    try {
      const r = await upsertTab(tab, tabContainers, gids)
      console.log(`  ${tab}: +${r.written} new, ${r.updated} updated, ${r.etaChanged} ETA changes`)
    } catch (err) {
      console.error(`  ${tab}: ERROR — ${err.message}`)
    }
    // Pause between tabs to stay under Sheets write quota (300 req/min)
    await sleep(12000)
  }

  // Longer pause between batches
  await sleep(20000)
}

console.log('\nAll done.')
