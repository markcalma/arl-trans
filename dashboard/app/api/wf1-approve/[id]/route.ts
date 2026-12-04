import { NextRequest, NextResponse } from 'next/server'
import { getWF1Batch, updateWF1BatchStatus, enqueueSheetWrite } from '@/lib/db'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const batch = getWF1Batch(id)

  if (!batch) {
    return NextResponse.json({ error: 'Batch not found' }, { status: 404 })
  }
  if (batch.status !== 'pending_review') {
    return NextResponse.json({ error: 'Batch already processed' }, { status: 400 })
  }

  const isTeamThree = batch.sourceFormat === 'team3'

  // Mark approved immediately — Sheets write happens asynchronously via sheets_queue
  updateWF1BatchStatus(id, 'approved', { reviewedAt: new Date().toISOString() })

  // Enqueue Sheets writes — the worker's sheets-writer.ts processes them within 10s
  enqueueSheetWrite(id, 'load_board')
  if (!isTeamThree) enqueueSheetWrite(id, 'master_list')

  return NextResponse.json({ ok: true, status: 'approved', sheetsStatus: 'queued' })
}
