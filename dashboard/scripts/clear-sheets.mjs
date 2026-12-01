/**
 * clear-sheets.mjs
 *
 * Clears all data rows (keeps row 1 header) from every tab on both
 * the Load Board and Master Container List sheets.
 *
 * Usage: node scripts/clear-sheets.mjs
 */

import { google } from 'googleapis';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load env vars
const envPath = path.join(__dirname, '..', '.env.local');
for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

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

async function clearSheet(sheets, spreadsheetId, label) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const tabs = meta.data.sheets.map(s => s.properties.title);

  console.log(`\n${label} (${tabs.length} tabs)`);

  let totalCleared = 0;

  for (const tab of tabs) {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `'${tab}'!A:A`,
    });
    const rowCount = (res.data.values || []).length;

    if (rowCount <= 1) {
      console.log(`  ${tab}: already empty`);
      continue;
    }

    await sheets.spreadsheets.values.clear({
      spreadsheetId,
      range: `'${tab}'!A2:AZ`,
    });

    const cleared = rowCount - 1;
    totalCleared += cleared;
    console.log(`  ${tab}: cleared ${cleared} rows`);
  }

  console.log(`  → ${totalCleared} total rows cleared`);
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║   CLEAR SHEETS — Demo Reset                  ║');
  console.log(`║   ${new Date().toLocaleString().padEnd(46)}║`);
  console.log('╚══════════════════════════════════════════════╝');

  const auth = getAuth();
  const sheets = google.sheets({ version: 'v4', auth });

  await clearSheet(sheets, process.env.GOOGLE_SHEET_ID_LOADBOARD, 'LOAD BOARD');
  await clearSheet(sheets, process.env.GOOGLE_SHEET_ID_MASTER,    'MASTER LIST');

  console.log('\nBoth sheets cleared. Ready for demo.\n');
}

main().catch(err => { console.error(err); process.exit(1); });
