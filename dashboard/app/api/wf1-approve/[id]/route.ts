import { NextRequest, NextResponse } from 'next/server'
import { getWF1Batch, updateWF1BatchStatus } from '@/lib/db'
import { upsertWF1ContainersToLoadBoard, upsertWF1ContainersToMasterList } from '@/lib/sheets'
import { acquireLock, releaseLock } from '@/lib/resync-lock'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const batch = getWF1Batch(id)

  if (!batch) {
    return NextResponse.json({ error: 'Batch not found' }, { status: 404 })
  }
  if (batch.status !== 'pending_review') {
    return NextResponse.json({ error: 'Batch already processed' }, { status: 400 })
  }

  if (!acquireLock(id)) {
    return NextResponse.json({ error: 'Sync already in progress for this batch' }, { status: 409 })
  }

  const now = new Date().toISOString()
  const isTeamThree = batch.sourceFormat === 'team3'

  // Mark approved immediately so the UI can refresh without waiting for Sheets
  updateWF1BatchStatus(id, 'approved', { reviewedAt: now, sheetsWrittenAt: now })

  // Write to Sheets in the background — don't await
  Promise.allSettled([
    upsertWF1ContainersToLoadBoard(batch.containers),
    isTeamThree ? Promise.resolve() : upsertWF1ContainersToMasterList(batch.containers),
  ]).then(([lbResult, mlResult]) => {
    if (lbResult.status === 'rejected') console.error(`[approve/${id}] Load Board write failed:`, lbResult.reason)
    if (mlResult.status === 'rejected') console.error(`[approve/${id}] Master List write failed:`, mlResult.reason)
  }).finally(() => releaseLock(id))

  return NextResponse.json({ ok: true, status: 'approved', sheetsStatus: 'writing' })
}
