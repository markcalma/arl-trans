/**
 * One-off backfill: normalize destination strings in all water_report_batches rows.
 * Run on VPS after deploying 0A:
 *   cd /opt/arl-trans/dashboard && node scripts/normalize-destinations.mjs
 */
import Database from 'better-sqlite3'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DB_PATH = path.join(__dirname, '..', 'data', 'arl.db')

function normalizeDestination(loc) {
  if (!loc) return 'Unknown'
  const u = loc.toUpperCase()
  if (u.includes('STOCKTON')) return 'Stockton'
  if (u.includes('EXTON') || u.includes('PENNSYLVANIA') || /\bPA\b/.test(u)) return 'Exton / PA'
  if (u.includes('VACAVILLE')) return 'Vacaville'
  if (u.includes('CARSON')) return 'Carson'
  if (u.includes('OAKLAND')) return 'Oakland'
  if (u.includes('CALIFORNIA INNOV') || u.includes('CA INNOV')) return 'Ontario (CA Innovations)'
  if (u.includes('ONTARIO') || u.includes('FONTANA') || u.includes('CHINO') || u.includes('RANCHO CUCAMONGA')) return 'Ontario'
  if (u.includes('NEW YORK') || u.includes('NEW JERSEY') || /\bNY\b/.test(u) || /\bNJ\b/.test(u) || u.includes('NEWARK') || u.includes('ELIZABETH')) return 'NY / NJ'
  return loc || 'Unknown'
}

const db = new Database(DB_PATH)
const rows = db.prepare('SELECT id, containers FROM water_report_batches').all()

let totalBatches = 0
let totalContainers = 0
let changedContainers = 0

const update = db.prepare('UPDATE water_report_batches SET containers = ? WHERE id = ?')

for (const row of rows) {
  let containers
  try { containers = JSON.parse(row.containers) } catch { continue }

  let changed = false
  for (const c of containers) {
    const normalized = normalizeDestination(c.destination || '')
    if (normalized !== c.destination) {
      c.destination = normalized
      changed = true
      changedContainers++
    }
    totalContainers++
  }

  if (changed) {
    update.run(JSON.stringify(containers), row.id)
  }
  totalBatches++
}

console.log(`Done. Scanned ${totalBatches} batches, ${totalContainers} containers, updated ${changedContainers} destination fields.`)
