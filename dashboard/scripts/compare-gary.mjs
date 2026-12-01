/**
 * compare-gary.mjs
 *
 * Compares Gary's Nov 28 cross-check Excel files against the app's Load Board
 * in Google Sheets. Run after a Re-sync on the dashboard for fresh data.
 *
 * Usage: node scripts/compare-gary.mjs
 */

import XLSX from 'xlsx';
import { google } from 'googleapis';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load env vars
const envPath = path.join(__dirname, '..', '.env.local');
const envContent = fs.readFileSync(envPath, 'utf8');
for (const line of envContent.split('\n')) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const GARY_BASE = 'C:/Users/28mar/OneDrive/Dev/greg-clarke-arlv2/materials/gary excel nov 28';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function str(v) { return String(v == null ? '' : v).trim(); }

function serialToISO(v) {
  if (!v || typeof v !== 'number' || isNaN(v)) return '';
  const d = new Date((v - 25569) * 86400 * 1000);
  return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
}

function normDate(v) {
  if (!v) return '';
  if (typeof v === 'number') return serialToISO(v);
  const s = str(v);
  if (!s) return '';
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : d.toISOString().split('T')[0];
}

// Loose equality: trim, uppercase, collapse whitespace
function looseEq(a, b) {
  return str(a).toUpperCase().replace(/\s+/g, ' ') ===
         str(b).toUpperCase().replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------------------
// Read Gary's Excel
// Gary format (both Exton Sheet1 and Stockton Sheet2):
//   col 0  = FREE DAYS   col 1 = CARRIER    col 2 = TRUNK VESSEL
//   col 3  = SIZE/TYPE   col 4 = CONTAINER  col 5 = BL
//   col 7  = PO          col 9 = ETA        col 10 = DESTINATION
//   col 11 = TERMINAL    col 14 = LFD
//   col 28 = FW-BL (Exton Sheet1) | col 29 = FW-BL (Stockton Sheet2)
// ---------------------------------------------------------------------------
function readGaryFile(filePath, sheetIndex, fwBlCol) {
  const wb = XLSX.readFile(filePath);
  const ws = wb.Sheets[wb.SheetNames[sheetIndex]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  return rows
    .slice(1) // skip header
    .filter(r => /^[A-Z]{4}\d{7}$/.test(str(r[4])))
    .map(r => ({
      containerNumber: str(r[4]),
      freeDays:        str(r[0]),
      carrier:         str(r[1]),
      vessel:          str(r[2]),
      size:            str(r[3]),
      bl:              str(r[5]),
      po:              str(r[7]),
      eta:             normDate(r[9]),
      destination:     str(r[10]),
      terminal:        str(r[11]),
      lfd:             normDate(r[14]),
      fwBl:            str(r[fwBlCol]),
    }));
}

// ---------------------------------------------------------------------------
// Google Sheets helpers
// ---------------------------------------------------------------------------
function getAuth() {
  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.OAUTH_REDIRECT_URI || 'http://localhost:3002/api/auth/gmail/callback',
  );
  const tokensPath = path.join(__dirname, '..', 'data', 'google-tokens.json');
  oauth2.setCredentials(JSON.parse(fs.readFileSync(tokensPath, 'utf8')));
  return oauth2;
}

// Returns Map<containerNumber, row[]> where row is 0-indexed array of cell values
async function readLoadBoardTab(sheets, spreadsheetId, tabName) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `'${tabName}'!A:AD`, // A(0) through AD(29)
  });
  const rows = res.data.values || [];
  const map = new Map();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const num = str(r[4]); // col E = Container #
    if (/^[A-Z]{4}\d{7}$/.test(num)) map.set(num, r);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Compare one location
// Load Board column layout (0-indexed):
//   A(0)=freeDays  B(1)=SSL/carrier  C(2)=vessel  D(3)=size  E(4)=container#
//   F(5)=houseBL   J(9)=ETA          L(11)=terminal
//   O(14)=LFD      Y(24)=gateFee     AC(28)=fwBl
// ---------------------------------------------------------------------------
function compareField(label, garyVal, appVal, diffs) {
  if (!garyVal && !str(appVal)) return; // both blank → skip
  if (!looseEq(garyVal, str(appVal))) {
    diffs.push({ field: label, gary: garyVal, app: str(appVal) });
  }
}

function compareContainers(label, garyContainers, appMap) {
  const missing   = [];
  const perfect   = [];
  const withDiffs = [];

  for (const g of garyContainers) {
    const appRow = appMap.get(g.containerNumber);
    if (!appRow) { missing.push(g); continue; }

    const diffs = [];
    compareField('free days', g.freeDays,  str(appRow[0]),      diffs); // col A
    compareField('carrier',   g.carrier,   str(appRow[1]),      diffs); // col B
    compareField('vessel',    g.vessel,    str(appRow[2]),      diffs); // col C
    compareField('ETA',       g.eta,       normDate(appRow[9]), diffs); // col J
    // terminal excluded: Gary abbreviates NJ terminals but keeps full addresses for CA — inconsistent
    // LFD: only compare when Gary has a value (mostly blank)
    if (g.lfd) compareField('LFD', g.lfd, normDate(appRow[14]), diffs); // col O
    // FW-BL: only compare when Gary has a value
    if (g.fwBl) compareField('FW-BL', g.fwBl, str(appRow[28]), diffs); // col AC

    if (diffs.length === 0) perfect.push(g.containerNumber);
    else withDiffs.push({ container: g.containerNumber, diffs });
  }

  const divider = '─'.repeat(64);
  console.log(`\n${'═'.repeat(64)}`);
  console.log(` ${label}`);
  console.log(`${'═'.repeat(64)}`);
  console.log(` Gary: ${garyContainers.length} containers   |   App Load Board: ${appMap.size} rows`);
  console.log(divider);
  console.log(` ✅ Matched perfectly:    ${perfect.length}`);
  console.log(` ⚠️  Matched with diffs:  ${withDiffs.length}`);
  console.log(` ❌ Missing from app:     ${missing.length}`);
  console.log(` ➕ Extra in app (not in Gary's): ${Math.max(0, appMap.size - garyContainers.length + missing.length)}`);

  if (withDiffs.length > 0) {
    console.log(`\n FIELD DIFFERENCES (up to 30 shown):`);
    for (const m of withDiffs.slice(0, 30)) {
      console.log(`  ${m.container}`);
      for (const d of m.diffs) {
        const gary = d.gary || '(blank)';
        const app  = d.app  || '(blank)';
        console.log(`    ${d.field.padEnd(10)} Gary: "${gary}"  →  App: "${app}"`);
      }
    }
    if (withDiffs.length > 30) console.log(`  ... and ${withDiffs.length - 30} more`);
  }

  if (missing.length > 0) {
    console.log(`\n MISSING FROM APP (up to 15 shown):`);
    for (const g of missing.slice(0, 15)) {
      console.log(`  ${g.containerNumber}  ETA: ${g.eta}  carrier: ${g.carrier}  vessel: ${g.vessel}`);
    }
    if (missing.length > 15) console.log(`  ... and ${missing.length - 15} more`);
  }

  // Field accuracy summary
  const totalMatched = perfect.length + withDiffs.length;
  if (totalMatched > 0) {
    const fieldCounts = {};
    for (const m of withDiffs) {
      for (const d of m.diffs) {
        fieldCounts[d.field] = (fieldCounts[d.field] || 0) + 1;
      }
    }
    if (Object.keys(fieldCounts).length > 0) {
      console.log(`\n FIELD MISMATCH COUNTS (out of ${totalMatched} matched containers):`);
      for (const [field, count] of Object.entries(fieldCounts).sort((a,b) => b[1]-a[1])) {
        const pct = Math.round(count / totalMatched * 100);
        console.log(`  ${field.padEnd(12)} ${count} containers differ (${pct}% mismatch)`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║   GARY vs APP LOAD BOARD — Comparison Report               ║');
  console.log(`║   Run: ${new Date().toLocaleString().padEnd(52)}║`);
  console.log('╚════════════════════════════════════════════════════════════╝');
  console.log('\nNote: Run "Re-sync to Sheets" on the VPS dashboard first for fresh data.\n');

  // Read Gary's files
  const garyExton = readGaryFile(
    GARY_BASE + '/AMERCARE EXTON NOVEMBER DECEMBER JANUARY NOVEMBER 28  2026 1.xlsx',
    0, // Sheet1
    28, // FW-BL at col 28 for Exton
  );
  const garyStockton = readGaryFile(
    GARY_BASE + '/AMERCARE STOCKTON NOVEMBER DECEMBER JANUARY 2026 NOVEMBER 28 2026.xlsx',
    1, // Sheet2
    29, // FW-BL at col 29 for Stockton
  );

  console.log(`Gary's files loaded:`);
  console.log(`  Exton:    ${garyExton.length} containers`);
  console.log(`  Stockton: ${garyStockton.length} containers`);

  // Connect to Google Sheets
  const auth = getAuth();
  const sheets = google.sheets({ version: 'v4', auth });
  const lbId = process.env.GOOGLE_SHEET_ID_LOADBOARD;

  if (!lbId) { console.error('GOOGLE_SHEET_ID_LOADBOARD not set'); process.exit(1); }

  console.log('\nFetching Load Board tabs from Google Sheets...');
  const [appExton, appStockton] = await Promise.all([
    readLoadBoardTab(sheets, lbId, 'Exton / PA'),
    readLoadBoardTab(sheets, lbId, 'STOCKTON'),
  ]);
  console.log(`  Exton / PA:  ${appExton.size} containers`);
  console.log(`  STOCKTON:    ${appStockton.size} containers`);

  // Compare
  compareContainers('EXTON / PA', garyExton, appExton);
  compareContainers('STOCKTON',   garyStockton, appStockton);

  console.log('\n');
}

main().catch(err => { console.error(err); process.exit(1); });
