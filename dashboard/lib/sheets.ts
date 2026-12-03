import { google } from 'googleapis'
import fs from 'fs'
import path from 'path'
import { WFDOOrder, WF1Container } from './types'

const TOKENS_PATH = path.join(process.cwd(), 'data', 'google-tokens.json')
const REDIRECT_URI = process.env.OAUTH_REDIRECT_URI ?? 'http://localhost:3002/api/auth/gmail/callback'

function getAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set')

  const oauth2 = new google.auth.OAuth2(clientId, clientSecret, REDIRECT_URI)

  if (!fs.existsSync(TOKENS_PATH)) {
    throw new Error('Google tokens not found. Run: npx ts-node scripts/google-auth.ts')
  }
  const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'))
  oauth2.setCredentials(tokens)

  oauth2.on('tokens', (newTokens) => {
    const existing = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'))
    fs.writeFileSync(TOKENS_PATH, JSON.stringify({ ...existing, ...newTokens }, null, 2))
  })

  return oauth2
}

function getMasterSheetId(): string {
  const id = process.env.GOOGLE_SHEET_ID_MASTER
  if (!id) throw new Error('GOOGLE_SHEET_ID_MASTER must be set')
  return id
}

function getLoadBoardSheetId(): string {
  const id = process.env.GOOGLE_SHEET_ID_LOADBOARD
  if (!id) throw new Error('GOOGLE_SHEET_ID_LOADBOARD must be set')
  return id
}

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

// "3-17" — used for column A of Master Container List
function formatShortDate(dateStr: string | undefined | null): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')}`
}

// "3-20-25" — used inside the "LT M-DD-YY" format for column K
function formatLTDate(dateStr: string | undefined | null): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  const yy = String(d.getFullYear()).slice(2)
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')}-${yy}`
}

// ---------------------------------------------------------------------------
// Route delivery location → Load Board tab name
//
// Tabs: NEW NY/NJ LANES | Exton / PA | LOLO COMPLETE | VACAVILLE |
//       Ontario Amer | New Ontario (California Innovations) |
//       CARSON | STOCKTON | OAKLAND (Direct Del Sister Comp)
// ---------------------------------------------------------------------------
function resolveLoadBoardTab(deliveryLocation: string): string {
  const loc = (deliveryLocation ?? '').toUpperCase()

  if (loc.includes('VACAVILLE')) return 'VACAVILLE'
  if (loc.includes('CARSON')) return 'CARSON'
  if (loc.includes('STOCKTON')) return 'STOCKTON'
  if (loc.includes('OAKLAND')) return 'OAKLAND (Direct Del Sister Comp)'

  if (loc.includes('EXTON') || loc.includes('PENNSYLVANIA') ||
      /\bPA\b/.test(loc)) return 'Exton / PA'

  if (loc.includes('NEW YORK') || loc.includes('NEW JERSEY') ||
      /\bNY\b/.test(loc) || /\bNJ\b/.test(loc) ||
      loc.includes('NEWARK') || loc.includes('ELIZABETH')) return 'NEW NY/NJ LANES'

  if (loc.includes('CALIFORNIA INNOV') || loc.includes('CA INNOV')) {
    return 'New Ontario (California Innovations)'
  }

  if (loc.includes('ONTARIO') || loc.includes('FONTANA') ||
      loc.includes('CHINO') || loc.includes('RANCHO CUCAMONGA')) return 'Ontario Amer'

  console.warn(`[sheets] No tab match for delivery location "${deliveryLocation}" — defaulting to NEW NY/NJ LANES`)
  return 'NEW NY/NJ LANES'
}

// ---------------------------------------------------------------------------
// Read the first row of a tab (for debugging / verification)
// ---------------------------------------------------------------------------
export async function getSheetHeaders(sheetId: string, tabName: string): Promise<string[]> {
  const auth = getAuthClient()
  const sheets = google.sheets({ version: 'v4', auth })
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range: `${tabName}!1:1`,
  })
  return (res.data.values?.[0] ?? []) as string[]
}

// ---------------------------------------------------------------------------
// Upsert to Load Board — tab selected by delivery location
//
// Column order (all location tabs share this structure):
// A: SSL FREE DAYS  B: SSL  C: VESSEL  D: SIZE  E: Container #
// F: HOUSE BOL  G: Load #  H: REF #  I: Date DO RECEIVED  J: ETA
// K: DELIVERY LOCATION  L: TERMINAL  (M–AD filled later by ops team)
//
// WF-DO owns: E, F, I, J, K, L — A/B/C/D/G/H are WF1 / ops territory.
// If the container already exists: partial-update WF-DO columns only.
// If new: append a full row with WF1 columns left blank.
// ---------------------------------------------------------------------------
export async function appendToLoadBoard(order: WFDOOrder): Promise<void> {
  const auth = getAuthClient()
  const sheets = google.sheets({ version: 'v4', auth })
  const spreadsheetId = getLoadBoardSheetId()

  const deliveryLoc = order.consigneeAddress || order.portLocation || ''
  const tab = resolveLoadBoardTab(deliveryLoc)
  const doDate = order.receivedAt
    ? new Date(order.receivedAt).toLocaleDateString('en-US')
    : ''

  // Split "CSGU6635756, CSNU2574923" into separate rows — one per container
  const containerNumbers = order.containerNumber.split(',').map(s => s.trim()).filter(Boolean)
  const existingMap = await readColumnIndex(sheets, spreadsheetId, tab, 'E')
  const gids = await getSheetGids(sheets, spreadsheetId)

  for (const containerNum of containerNumbers) {
    const existingRow = existingMap.get(containerNum)

    if (existingRow) {
      // Partial update — only touch WF-DO-owned columns, leave A/B/C/D alone
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `'${tab}'!F${existingRow}`, values: [[order.masterBL || '']] },
            { range: `'${tab}'!I${existingRow}`, values: [[doDate]] },
            { range: `'${tab}'!J${existingRow}`, values: [[order.arrivalDate || '']] },
            { range: `'${tab}'!K${existingRow}`, values: [[deliveryLoc]] },
            { range: `'${tab}'!L${existingRow}`, values: [[order.portLocation || '']] },
          ],
        },
      })
      console.log(`[sheets] Load Board → updated row ${existingRow} in "${tab}" for ${containerNum}`)
    } else {
      // New container — append full row; leave WF1 columns (A/B/C/D) blank
      const row = [
        '',                       // A: SSL FREE DAYS — WF1 fills
        '',                       // B: SSL — WF1 fills
        '',                       // C: VESSEL — WF1 fills
        '',                       // D: SIZE — WF1 fills
        containerNum,             // E: Container #
        order.masterBL || '',     // F: HOUSE BOL
        '',                       // G: Load #
        '',                       // H: REF #
        doDate,                   // I: Date DO RECEIVED
        order.arrivalDate || '',  // J: ETA
        deliveryLoc,              // K: DELIVERY LOCATION
        order.portLocation || '', // L: TERMINAL
      ]
      const appendRes = await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `'${tab}'!A:A`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [row] },
      })
      const updatedRange = appendRes.data.updates?.updatedRange
      const sheetGid = gids.get(tab)
      if (updatedRange && sheetGid != null) {
        const rows = parseAppendedRows(updatedRange)
        if (rows) {
          try { await highlightRowsBlue(sheets, spreadsheetId, sheetGid, rows.start, rows.end) } catch { /* non-fatal */ }
        }
      }
      console.log(`[sheets] Load Board → appended to "${tab}" for ${containerNum}`)
    }
  }
}

// ---------------------------------------------------------------------------
// Upsert to Master Container List — always "Original" tab
//
// Column order:
// A: date slot ("3-17")  B: Container #  C: Truck Load  D: Custom Ref (BOL)
// E: PO Number  F: Pick up (terminal)  G: Size  H: Delivery Location
// I: Customer  J: Carrier  K: DO Sent to Carrier ("LT M-DD-YY")
// L: Rate Con  M: Truckmen  N: Consignee  O: ETA to Port / Rail
//
// WF-DO owns: A, B, D, H, I, K, N, O — E/G/J are WF1 / ops territory.
// If the container already exists: partial-update WF-DO columns only.
// If new: append a full row with WF1 columns left blank.
// ---------------------------------------------------------------------------
export async function appendToMasterList(order: WFDOOrder): Promise<void> {
  const auth = getAuthClient()
  const sheets = google.sheets({ version: 'v4', auth })
  const spreadsheetId = getMasterSheetId()

  const ltDate = order.sentAt ? `LT ${formatLTDate(order.sentAt)}` : ''

  // Split "CSGU6635756, CSNU2574923" into separate rows — one per container
  const containerNumbers = order.containerNumber.split(',').map(s => s.trim()).filter(Boolean)
  const existingMap = await readColumnIndex(sheets, spreadsheetId, 'Original', 'B')
  const gids = await getSheetGids(sheets, spreadsheetId)

  for (const containerNum of containerNumbers) {
    const existingRow = existingMap.get(containerNum)

    if (existingRow) {
      // Partial update — only touch WF-DO-owned columns, leave E/G/J (WF1) alone
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `'Original'!A${existingRow}`, values: [[formatShortDate(order.arrivalDate)]] },
            { range: `'Original'!D${existingRow}`, values: [[order.masterBL || '']] },
            { range: `'Original'!F${existingRow}`, values: [[order.portLocation || '']] },
            { range: `'Original'!H${existingRow}`, values: [[order.consigneeAddress || '']] },
            { range: `'Original'!I${existingRow}`, values: [[order.customer || order.consignee || '']] },
            { range: `'Original'!K${existingRow}`, values: [[ltDate]] },
            { range: `'Original'!N${existingRow}`, values: [[order.consignee || '']] },
            { range: `'Original'!O${existingRow}`, values: [[order.arrivalDate || '']] },
          ],
        },
      })
      console.log(`[sheets] Master List → updated row ${existingRow} in "Original" for ${containerNum}`)
    } else {
      // New container — append full row; leave WF1 columns (E/G/J) blank
      const row = [
        formatShortDate(order.arrivalDate), // A: date slot
        containerNum,                        // B: Container #
        '',                                  // C: Truck Load — ops fills
        order.masterBL || '',                // D: Custom Ref (BOL)
        '',                                  // E: PO Number — WF1 fills
        order.portLocation || '',            // F: Pick up (terminal)
        '',                                  // G: Size — WF1 fills
        order.consigneeAddress || '',        // H: Delivery Location
        order.customer || order.consignee || '', // I: Customer abbreviation
        '',                                  // J: Carrier (SSL) — WF1 fills
        ltDate,                              // K: DO Sent to Carrier
        '',                                  // L: Rate Con — ops fills
        '',                                  // M: Truckmen — ops fills
        order.consignee || '',               // N: Consignee
        order.arrivalDate || '',             // O: ETA to Port / Rail
      ]
      const appendRes = await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `'Original'!A:A`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [row] },
      })
      const updatedRange = appendRes.data.updates?.updatedRange
      const sheetGid = gids.get('Original')
      if (updatedRange && sheetGid != null) {
        const rowRange = parseAppendedRows(updatedRange)
        if (rowRange) {
          try { await highlightRowsBlue(sheets, spreadsheetId, sheetGid, rowRange.start, rowRange.end) } catch { /* non-fatal */ }
        }
      }
      console.log(`[sheets] Master List → appended to "Original" for ${containerNum}`)
    }
  }
}

// ---------------------------------------------------------------------------
// WF1 row builders
// ---------------------------------------------------------------------------
function buildLoadBoardRow(container: WF1Container): string[] {
  // 29-element array covering cols A(0) through AC(28).
  // Sparse: intermediate ops columns (M, N, P-X, Z-AB) left blank.
  const row: string[] = new Array(29).fill('')
  row[0]  = container.freeDays != null ? String(container.freeDays) : ''  // A: SSL FREE DAYS
  row[1]  = container.sslLine || ''                                         // B: SSL
  row[2]  = container.vessel || ''                                          // C: VESSEL
  row[3]  = container.size || ''                                            // D: SIZE
  row[4]  = container.containerNumber || ''                                 // E: Container #
  row[5]  = container.bl || ''                                              // F: HOUSE BOL
  row[6]  = ''                                                              // G: Load #
  row[7]  = container.po || ''                                              // H: REF #
  row[8]  = ''                                                              // I: Date DO RECEIVED
  row[9]  = container.eta || ''                                             // J: ETA
  row[10] = container.destination || ''                                     // K: DELIVERY LOCATION
  row[11] = container.terminal || ''                                        // L: TERMINAL
  // M(12), N(13) = blank — ops fills MSC Chassis, EXAM/COMMENTS
  row[14] = container.lfd || ''                                             // O: LFD
  // P(15)–X(23) = blank — ops fills Out-gate Date, etc.
  row[24] = container.gateFee || ''                                         // Y: COMMENTS (gate fee)
  // Z(25)–AB(27) = blank
  row[28] = container.fwBl || ''                                            // AC: Ocean BOL # (FW-BL)
  return row
}

function buildMasterListRow(container: WF1Container): string[] {
  return [
    formatShortDate(container.eta),     // A: date slot ("3-17")
    container.containerNumber || '',    // B: Container #
    '',                                 // C: Truck Load
    container.bl || '',                 // D: Custom Ref (BOL)
    container.po || '',                 // E: PO Number
    container.terminal || '',           // F: Pick up (terminal)
    container.size || '',               // G: Size
    container.destination || '',        // H: Delivery Location
    '',                                 // I: Customer
    container.sslLine || '',            // J: Carrier (SSL line)
    '',                                 // K: DO Sent to Carrier
    '',                                 // L: Rate Con
    '',                                 // M: Truckmen
    '',                                 // N: Consignee
    container.eta || '',                // O: ETA to Port / Rail
  ]
}

// Split an array into chunks of at most `size` elements.
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

// Get map of tab name → numeric sheetId (needed for formatting requests)
async function getSheetGids(
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  try {
    const res = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties' })
    for (const s of res.data.sheets ?? []) {
      const title = s.properties?.title
      const id = s.properties?.sheetId
      if (title != null && id != null) map.set(title, id)
    }
  } catch { /* ignore */ }
  return map
}

// Apply blue background highlight to a row range (0-based indices, endRowIndex exclusive)
async function highlightRowsBlue(
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  sheetId: number,
  startRowIndex: number,
  endRowIndex: number,
): Promise<void> {
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{
        repeatCell: {
          range: { sheetId, startRowIndex, endRowIndex },
          cell: { userEnteredFormat: { backgroundColor: { red: 0.565, green: 0.737, blue: 0.953 } } },
          fields: 'userEnteredFormat.backgroundColor',
        },
      }],
    },
  })
}

// Parse the row range returned by sheets.values.append (e.g. "'STOCKTON'!A100:L105")
function parseAppendedRows(updatedRange: string): { start: number; end: number } | null {
  const match = updatedRange.match(/[A-Z]+(\d+):[A-Z]+(\d+)$/)
  if (!match) return null
  return { start: parseInt(match[1]) - 1, end: parseInt(match[2]) }
}

// Read a single column from a sheet tab and return a map of value → 1-based row number.
async function readColumnIndex(
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  tab: string,
  col: string,
): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `'${tab}'!${col}:${col}`,
    })
    const values = res.data.values ?? []
    for (let i = 0; i < values.length; i++) {
      const v = String(values[i]?.[0] ?? '').trim()
      if (v) map.set(v, i + 1)
    }
  } catch {
    // Tab may not exist yet — treat as empty
  }
  return map
}

// Read a single column and return a map of 1-based row number → cell value.
async function readColumnByRow(
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  tab: string,
  col: string,
): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `'${tab}'!${col}:${col}`,
    })
    const values = res.data.values ?? []
    for (let i = 0; i < values.length; i++) {
      const v = String(values[i]?.[0] ?? '').trim()
      if (v) map.set(i + 1, v)
    }
  } catch { /* treat as empty */ }
  return map
}

// Highlight a set of non-contiguous rows blue in one batchUpdate call.
async function highlightSpecificRowsBlue(
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  sheetId: number,
  rowNumbers: number[], // 1-based
): Promise<void> {
  if (rowNumbers.length === 0) return
  const requests = rowNumbers.map((rowNum) => ({
    repeatCell: {
      range: { sheetId, startRowIndex: rowNum - 1, endRowIndex: rowNum },
      cell: { userEnteredFormat: { backgroundColor: { red: 0.565, green: 0.737, blue: 0.953 } } },
      fields: 'userEnteredFormat.backgroundColor',
    },
  }))
  await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } })
}

// ---------------------------------------------------------------------------
// WF1 — Upsert containers to Load Board
// Batches all updates into one batchUpdate call per tab, all appends into
// one append call per tab — reduces 356 API calls to ~3 per tab.
// ---------------------------------------------------------------------------
export interface UpsertResult {
  written: number
  updated: number
  errors: string[]
  tabs: Record<string, { written: number; updated: number }>
}

export async function upsertWF1ContainersToLoadBoard(
  containers: WF1Container[],
): Promise<UpsertResult> {
  const auth = getAuthClient()
  const sheets = google.sheets({ version: 'v4', auth })
  const spreadsheetId = getLoadBoardSheetId()

  let written = 0, updated = 0
  const errors: string[] = []
  const tabs: Record<string, { written: number; updated: number }> = {}

  const gids = await getSheetGids(sheets, spreadsheetId)
  const byTab = new Map<string, WF1Container[]>()
  for (const c of containers) {
    const tab = resolveLoadBoardTab(c.destination)
    if (!byTab.has(tab)) byTab.set(tab, [])
    byTab.get(tab)!.push(c)
  }

  for (const [tab, tabContainers] of byTab) {
    const [existingMap, existingEtaMap] = await Promise.all([
      readColumnIndex(sheets, spreadsheetId, tab, 'E'),
      readColumnByRow(sheets, spreadsheetId, tab, 'J'),
    ])

    const updateData: { range: string; values: string[][] }[] = []
    const newRows: string[][] = []
    const etaChangedRows: number[] = []
    let tabWritten = 0, tabUpdated = 0

    for (const container of tabContainers) {
      const row = buildLoadBoardRow(container)
      const existingRowNum = existingMap.get(container.containerNumber)
      if (existingRowNum) {
        // Update existing row cell-by-cell, skipping blank values so a source
        // that lacks carrier/vessel (team3) doesn't overwrite data another source wrote.
        // M/N left untouched — ops fills MSC Chassis and EXAM/COMMENTS there.
        const r = existingRowNum
        const push = (col: string, val: string) => {
          if (val !== '') updateData.push({ range: `'${tab}'!${col}${r}`, values: [[val]] })
        }
        push('A', row[0])   // freeDays
        push('B', row[1])   // carrier (sslLine) — skip blank (team3 has no carrier)
        push('C', row[2])   // vessel — skip blank (team3 has no vessel)
        push('D', row[3])   // size
        updateData.push({ range: `'${tab}'!E${r}`, values: [[row[4]]] }) // container# always
        push('F', row[5])   // BL
        push('H', row[7])   // PO
        push('J', row[9])   // ETA
        push('K', row[10])  // destination
        push('L', row[11])  // terminal
        push('O', row[14])  // LFD
        push('Y', row[24])  // gate fee — skip blank (team3 has no gate fee)
        push('AC', row[28]) // FW-BL — skip blank (team3 has no FW-BL)

        // Track rows where ETA changed so we can highlight them blue
        const prevEta = existingEtaMap.get(existingRowNum) ?? ''
        if (container.eta && container.eta !== prevEta) {
          etaChangedRows.push(existingRowNum)
        }
        tabUpdated++
      } else {
        newRows.push(row)
        tabWritten++
      }
    }

    try {
      if (updateData.length > 0) {
        for (const batch of chunk(updateData, 200)) {
          await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: { valueInputOption: 'USER_ENTERED', data: batch },
          })
        }
      }
      const sheetGid = gids.get(tab)
      if (etaChangedRows.length > 0 && sheetGid != null) {
        try { await highlightSpecificRowsBlue(sheets, spreadsheetId, sheetGid, etaChangedRows) } catch { /* non-fatal */ }
      }
      if (newRows.length > 0) {
        const appendRes = await sheets.spreadsheets.values.append({
          spreadsheetId,
          range: `'${tab}'!A:A`,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: newRows },
        })
        const updatedRange = appendRes.data.updates?.updatedRange
        if (updatedRange && sheetGid != null) {
          const rowRange = parseAppendedRows(updatedRange)
          if (rowRange) {
            try { await highlightRowsBlue(sheets, spreadsheetId, sheetGid, rowRange.start, rowRange.end) } catch { /* non-fatal */ }
          }
        }
      }
    } catch (err) {
      errors.push(`Load Board "${tab}" batch failed: ${String(err)}`)
    }

    tabs[tab] = { written: tabWritten, updated: tabUpdated }
    written += tabWritten
    updated += tabUpdated
    console.log(`[sheets/wf1] Load Board "${tab}": ${tabWritten} added, ${tabUpdated} updated, ${etaChangedRows.length} ETA changes highlighted`)
  }

  return { written, updated, errors, tabs }
}

// ---------------------------------------------------------------------------
// WF1 — Upsert containers to Master Container List
// Same batching approach: one batchUpdate + one append per call.
// ---------------------------------------------------------------------------
export async function upsertWF1ContainersToMasterList(
  containers: WF1Container[],
): Promise<UpsertResult> {
  const auth = getAuthClient()
  const sheets = google.sheets({ version: 'v4', auth })
  const spreadsheetId = getMasterSheetId()

  let written = 0, updated = 0
  const errors: string[] = []

  const existingMap = await readColumnIndex(sheets, spreadsheetId, 'Original', 'B')

  const updateData: { range: string; values: string[][] }[] = []
  const newRows: string[][] = []

  for (const container of containers) {
    const row = buildMasterListRow(container)
    const existingRowNum = existingMap.get(container.containerNumber)
    if (existingRowNum) {
      updateData.push({ range: `'Original'!A${existingRowNum}:O${existingRowNum}`, values: [row] })
      updated++
    } else {
      newRows.push(row)
      written++
    }
  }

  try {
    if (updateData.length > 0) {
      for (const batch of chunk(updateData, 200)) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: { valueInputOption: 'USER_ENTERED', data: batch },
        })
      }
    }
    if (newRows.length > 0) {
      const appendRes = await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `'Original'!A:A`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: newRows },
      })
      const gids = await getSheetGids(sheets, spreadsheetId)
      const updatedRange = appendRes.data.updates?.updatedRange
      const sheetGid = gids.get('Original')
      if (updatedRange && sheetGid != null) {
        const rowRange = parseAppendedRows(updatedRange)
        if (rowRange) {
          try { await highlightRowsBlue(sheets, spreadsheetId, sheetGid, rowRange.start, rowRange.end) } catch { /* non-fatal */ }
        }
      }
    }
  } catch (err) {
    errors.push(`Master List batch failed: ${String(err)}`)
  }

  console.log(`[sheets/wf1] Master List "Original": ${written} added, ${updated} updated`)
  return { written, updated, errors, tabs: { Original: { written, updated } } }
}

// ---------------------------------------------------------------------------
// ETA Updates — update ETA/LFD/appointment for an existing container
// Updates MCL "Original" col O (ETA) and Load Board col J (ETA).
// ---------------------------------------------------------------------------
export async function updateContainerETA(
  containerNumber: string,
  fields: { newETA?: string | null; lastFreeDay?: string | null; appointmentDate?: string | null },
): Promise<{ mcl: boolean; loadBoard: boolean }> {
  const auth = getAuthClient()
  const sheets = google.sheets({ version: 'v4', auth })

  let mclUpdated = false
  let loadBoardUpdated = false

  // Update MCL "Original"
  if (fields.newETA) {
    try {
      const masterSheetId = getMasterSheetId()
      const mclIndex = await readColumnIndex(sheets, masterSheetId, 'Original', 'B')
      const rowNum = mclIndex.get(containerNumber)
      if (rowNum) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: masterSheetId,
          requestBody: {
            valueInputOption: 'USER_ENTERED',
            data: [
              { range: `'Original'!O${rowNum}`, values: [[fields.newETA]] },
              { range: `'Original'!A${rowNum}`, values: [[formatShortDate(fields.newETA)]] },
            ],
          },
        })
        mclUpdated = true
        console.log(`[sheets/eta] MCL updated ETA for ${containerNumber} → ${fields.newETA}`)
      }
    } catch (err) {
      console.error(`[sheets/eta] MCL update failed for ${containerNumber}:`, err)
    }
  }

  // Update Load Board — search all tabs
  if (fields.newETA) {
    try {
      const lbSheetId = getLoadBoardSheetId()
      const lbRes = await sheets.spreadsheets.get({ spreadsheetId: lbSheetId, fields: 'sheets.properties' })
      const tabs = (lbRes.data.sheets ?? []).map((s) => s.properties?.title).filter(Boolean) as string[]

      for (const tab of tabs) {
        const idx = await readColumnIndex(sheets, lbSheetId, tab, 'E')
        const rowNum = idx.get(containerNumber)
        if (rowNum) {
          await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId: lbSheetId,
            requestBody: {
              valueInputOption: 'USER_ENTERED',
              data: [{ range: `'${tab}'!J${rowNum}`, values: [[fields.newETA]] }],
            },
          })
          loadBoardUpdated = true
          console.log(`[sheets/eta] Load Board "${tab}" updated ETA for ${containerNumber} → ${fields.newETA}`)
          break
        }
      }
    } catch (err) {
      console.error(`[sheets/eta] Load Board update failed for ${containerNumber}:`, err)
    }
  }

  return { mcl: mclUpdated, loadBoard: loadBoardUpdated }
}
