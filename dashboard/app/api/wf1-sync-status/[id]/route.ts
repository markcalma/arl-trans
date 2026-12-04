import { NextRequest, NextResponse } from 'next/server'
import { getSheetsSyncStatus, SheetsQueueEntry, QueueStatus } from '@/lib/db'

interface EntryStatus {
  status: QueueStatus | 'skipped'
  result: { written: number; updated: number; tabs: Record<string, { written: number; updated: number }> } | null
  error: string | null
}

function toEntryStatus(entry: SheetsQueueEntry | null, skipped: boolean): EntryStatus {
  if (skipped) return { status: 'skipped', result: null, error: null }
  if (!entry) return { status: 'pending', result: null, error: null }
  return {
    status: entry.status,
    result: entry.result ? JSON.parse(entry.result) : null,
    error: entry.error ?? null,
  }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { loadBoard, masterList } = getSheetsSyncStatus(id)

  // If we have a load_board entry but no master_list entry, it was team3 (skipped)
  const masterListSkipped = loadBoard !== null && masterList === null

  return NextResponse.json({
    loadBoard: toEntryStatus(loadBoard, false),
    masterList: toEntryStatus(masterList, masterListSkipped),
  })
}
