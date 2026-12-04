// Processes the sheets_queue table — picks up pending entries and writes them
// to Google Sheets. Runs every 10s inside the worker process.
//
// Runs with cwd = dashboard/ (set in ecosystem.config.js).
import {
  claimNextSheetQueueEntry,
  markSheetQueueDone,
  markSheetQueueFailed,
  setSheetsWrittenAt,
  getWF1Batch,
} from '../dashboard/lib/db'
import {
  upsertWF1ContainersToLoadBoard,
  upsertWF1ContainersToMasterList,
} from '../dashboard/lib/sheets'

export async function runSheetsWriter(): Promise<void> {
  const entry = claimNextSheetQueueEntry()
  if (!entry) return

  const batch = getWF1Batch(entry.batchId)
  if (!batch) {
    markSheetQueueFailed(entry.id, 'Batch not found in DB', entry.retries)
    return
  }

  try {
    let result
    if (entry.sheet === 'load_board') {
      result = await upsertWF1ContainersToLoadBoard(batch.containers)
    } else {
      result = await upsertWF1ContainersToMasterList(batch.containers)
    }
    markSheetQueueDone(entry.id, JSON.stringify(result))
    setSheetsWrittenAt(entry.batchId)
    console.log(
      `[sheets-writer] ${entry.sheet} done for batch ${entry.batchId.slice(0, 8)} — ` +
      `${result.written} added, ${result.updated} updated`
    )
  } catch (err) {
    const error = String(err)
    console.error(`[sheets-writer] ${entry.sheet} failed for batch ${entry.batchId.slice(0, 8)} (retry ${entry.retries}):`, error)
    markSheetQueueFailed(entry.id, error, entry.retries)
  }
}
