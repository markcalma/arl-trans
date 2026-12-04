/**
 * Checks STOCKTON and Exton/PA tabs for duplicate container numbers.
 * Reports: total rows, duplicate container#s, row numbers of each duplicate.
 */
import Database from 'better-sqlite3'
import { google } from 'googleapis'
import fs from 'fs'

const TOKENS_PATH = 'data/google-tokens.json'
const LOAD_BOARD_ID = process.env.GOOGLE_SHEET_ID_LOADBOARD

if (!LOAD_BOARD_ID) {
  console.error('GOOGLE_SHEET_ID_LOADBOARD not set')
  process.exit(1)
}

const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'))
const auth = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
)
auth.setCredentials(tokens)
const sheets = google.sheets({ version: 'v4', auth })

async function checkTab(tabName) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: LOAD_BOARD_ID,
    range: `'${tabName}'!E:E`,
  })
  const values = res.data.values ?? []

  // Map containerNumber -> array of row numbers (1-based)
  const seen = new Map()
  for (let i = 0; i < values.length; i++) {
    const v = String(values[i]?.[0] ?? '').trim()
    if (!v || v.toLowerCase() === 'container' || v.toLowerCase() === 'container #') continue
    if (!seen.has(v)) seen.set(v, [])
    seen.get(v).push(i + 1)
  }

  const duplicates = [...seen.entries()].filter(([, rows]) => rows.length > 1)

  console.log(`\n=== ${tabName} ===`)
  console.log(`Total cells in col E: ${values.length}`)
  console.log(`Unique containers: ${seen.size}`)
  console.log(`Containers with duplicates: ${duplicates.length}`)

  if (duplicates.length > 0) {
    console.log('\nFirst 20 duplicates:')
    duplicates.slice(0, 20).forEach(([containerNum, rows]) => {
      console.log(`  ${containerNum} → rows ${rows.join(', ')}`)
    })
  }

  return duplicates
}

// Also check a specific container to see what data each of its rows has
async function inspectDuplicateRows(tabName, containerNum, rowNums) {
  console.log(`\n--- Inspect ${containerNum} in ${tabName} ---`)
  for (const rowNum of rowNums) {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: LOAD_BOARD_ID,
      range: `'${tabName}'!A${rowNum}:E${rowNum}`,
    })
    const row = res.data.values?.[0] ?? []
    console.log(`  Row ${rowNum}: freeDays="${row[0]}" carrier="${row[1]}" vessel="${row[2]}" size="${row[3]}" container="${row[4]}"`)
  }
}

const stocktonDups = await checkTab('STOCKTON')
const extonDups = await checkTab('Exton / PA')

// Inspect a sample of duplicates from each tab
if (stocktonDups.length > 0) {
  const sample = stocktonDups.slice(0, 3)
  for (const [num, rows] of sample) {
    await inspectDuplicateRows('STOCKTON', num, rows)
  }
}

if (extonDups.length > 0) {
  const sample = extonDups.slice(0, 3)
  for (const [num, rows] of sample) {
    await inspectDuplicateRows('Exton / PA', num, rows)
  }
}
