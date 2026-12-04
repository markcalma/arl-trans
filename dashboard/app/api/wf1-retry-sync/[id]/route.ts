import { NextRequest, NextResponse } from 'next/server'
import { getWF1Batch, requeueFailedSheetWrites, getSheetsSyncStatus } from '@/lib/db'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const batch = getWF1Batch(id)
  if (!batch) {
    return NextResponse.json({ error: 'Batch not found' }, { status: 404 })
  }

  const { loadBoard, masterList } = getSheetsSyncStatus(id)
  const hasFailed = loadBoard?.status === 'failed' || masterList?.status === 'failed'
  if (!hasFailed) {
    return NextResponse.json({ error: 'No failed entries to retry' }, { status: 400 })
  }

  requeueFailedSheetWrites(id)
  return NextResponse.json({ ok: true, status: 'requeued' })
}
