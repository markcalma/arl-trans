/**
 * Fixes "undefined" string values in containers JSON in the DB.
 * The vessel/FW-BL backfill script (session 17) used String(undefined) → "undefined"
 * instead of "". This patches all affected batch records.
 */
import Database from 'better-sqlite3'

const db = new Database('data/arl.db')
const batches = db.prepare('SELECT id, source_format, containers FROM water_report_batches').all()

let batchesFixed = 0
let fieldsFixed = 0

const update = db.prepare('UPDATE water_report_batches SET containers = ? WHERE id = ?')

for (const batch of batches) {
  const containers = JSON.parse(batch.containers || '[]')
  let changed = false

  for (const c of containers) {
    for (const field of ['vessel', 'fwBl', 'sslLine', 'terminal', 'size', 'bl', 'po', 'sealNumber']) {
      if (c[field] === 'undefined') {
        c[field] = ''
        changed = true
        fieldsFixed++
      }
    }
  }

  if (changed) {
    update.run(JSON.stringify(containers), batch.id)
    batchesFixed++
    console.log(`Fixed batch ${batch.id.slice(0,8)} (${batch.source_format})`)
  }
}

console.log(`\nDone: ${fieldsFixed} fields fixed across ${batchesFixed} batches`)
