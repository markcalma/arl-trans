// In-process lock preventing concurrent Sheets writes for the same batch.
// Without this, two simultaneous resync calls both read the sheet before
// either writes, see the same containers as "new", and append duplicates.

const inProgress = new Set<string>()

export function acquireLock(batchId: string): boolean {
  if (inProgress.has(batchId)) return false
  inProgress.add(batchId)
  return true
}

export function releaseLock(batchId: string): void {
  inProgress.delete(batchId)
}
