'use client'

import { useState, useTransition, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { WF1Batch } from '@/lib/types'
import { ChevronDown, RefreshCw, Loader2 } from 'lucide-react'

type BatchStatus = 'all' | 'pending_review' | 'approved' | 'rejected'
type QueueStatus = 'pending' | 'writing' | 'done' | 'failed' | 'skipped'

interface EntryStatus {
  status: QueueStatus
  result: { written: number; updated: number; tabs: Record<string, { written: number; updated: number }> } | null
  error: string | null
}

interface SyncStatus {
  loadBoard: EntryStatus
  masterList: EntryStatus
}

const STATUS_LABEL: Record<string, string> = {
  pending_review: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
}

const STATUS_COLOR: Record<string, string> = {
  pending_review: 'bg-yellow-100 text-yellow-800',
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800',
}

interface TabResult { written: number; updated: number }
interface ResyncResult {
  loadBoard: { written: number; updated: number; tabs: Record<string, TabResult> }
  masterList: { written: number; updated: number; tabs: Record<string, TabResult> }
  errors?: string[]
}

const FILTER_TABS: { key: BatchStatus; label: string }[] = [
  { key: 'pending_review', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'All' },
]

export function WF1BatchList({ initialBatches }: { initialBatches: WF1Batch[] }) {
  const router = useRouter()
  const [filter, setFilter] = useState<BatchStatus>('pending_review')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [actionError, setActionError] = useState<string | null>(null)
  const [resyncResult, setResyncResult] = useState<ResyncResult | null>(null)
  const [confirmReject, setConfirmReject] = useState<string | null>(null)

  // Phase 2: async approve sync polling
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [lastSyncedId, setLastSyncedId] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const pollCancelRef = useRef(false)

  function refresh() { window.location.reload() }

  // Poll sync status after approve
  useEffect(() => {
    if (!syncingId) return
    pollCancelRef.current = false

    async function poll() {
      if (pollCancelRef.current) return
      try {
        const res = await fetch(`/api/wf1-sync-status/${syncingId}`)
        const data: SyncStatus = await res.json()
        if (pollCancelRef.current) return
        setSyncStatus(data)

        const lb = data.loadBoard?.status
        const ml = data.masterList?.status
        const done = lb === 'done' && (ml === 'done' || ml === 'skipped')
        const failed = lb === 'failed' || ml === 'failed'

        if (done) {
          setSyncingId(null)
          setTimeout(refresh, 800)
        } else if (failed) {
          setSyncingId(null)
          // Keep syncStatus so the error + retry button show
        } else {
          setTimeout(poll, 3_000)
        }
      } catch {
        if (!pollCancelRef.current) setTimeout(poll, 3_000)
      }
    }

    poll()
    return () => { pollCancelRef.current = true }
  }, [syncingId])

  function approve(id: string) {
    setActionError(null)
    setSyncStatus(null)
    startTransition(async () => {
      try {
        const res = await fetch(`/api/wf1-approve/${id}`, { method: 'POST' })
        const data = await res.json()
        if (!res.ok) {
          setActionError(data.error ?? 'Approve failed')
        } else {
          // Start polling for sync status
          setSyncingId(id)
          setLastSyncedId(id)
        }
      } catch {
        setActionError('Request failed — check network and try again.')
      }
    })
  }

  function reject(id: string) {
    setConfirmReject(null)
    setActionError(null)
    setSyncStatus(null)
    startTransition(async () => {
      await fetch(`/api/wf1-reject/${id}`, { method: 'POST' })
      refresh()
    })
  }

  function resync(id: string) {
    setActionError(null)
    setResyncResult(null)
    setSyncStatus(null)
    startTransition(async () => {
      const res = await fetch(`/api/wf1-resync/${id}`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        setActionError(data.error ?? 'Re-sync failed')
      } else {
        setResyncResult(data)
        if (data.errors?.length) {
          setActionError(`${data.errors.length} error(s) during re-sync`)
        }
      }
      refresh()
    })
  }

  function retrySync(id: string) {
    setActionError(null)
    setSyncStatus(null)
    startTransition(async () => {
      const res = await fetch(`/api/wf1-retry-sync/${id}`, { method: 'POST' })
      if (res.ok) {
        setSyncingId(id)
      } else {
        const data = await res.json()
        setActionError(data.error ?? 'Retry failed')
      }
    })
  }

  const filtered = initialBatches.filter((b) => filter === 'all' || b.status === filter)

  const failedSyncBatchId =
    lastSyncedId &&
    syncStatus &&
    (syncStatus.loadBoard?.status === 'failed' || syncStatus.masterList?.status === 'failed')
      ? lastSyncedId
      : null

  return (
    <div className="space-y-4">
      {/* Syncing banner */}
      {syncingId && (
        <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-blue-100 px-5 py-4 flex items-center gap-3">
          <Loader2 size={16} className="animate-spin text-blue-600 shrink-0" />
          <p className="text-[13px] font-medium text-blue-800">Writing to Sheets…</p>
        </div>
      )}

      {/* Sync failed banner (after polling ends with failure) */}
      {!syncingId && syncStatus && (syncStatus.loadBoard?.status === 'failed' || syncStatus.masterList?.status === 'failed') && (
        <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-red-100 px-5 py-4">
          <p className="text-[13px] font-semibold text-red-700 mb-2">Sheets write failed</p>
          {syncStatus.loadBoard?.error && (
            <p className="text-[12px] text-red-600 mb-1">Load Board: {syncStatus.loadBoard.error}</p>
          )}
          {syncStatus.masterList?.error && (
            <p className="text-[12px] text-red-600 mb-1">Master List: {syncStatus.masterList.error}</p>
          )}
          {failedSyncBatchId && (
            <button
              onClick={() => retrySync(failedSyncBatchId)}
              disabled={isPending}
              className="mt-2 text-[12px] font-medium text-red-700 hover:text-red-900 underline disabled:opacity-50"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Resync result banner */}
      {resyncResult && !actionError && (
        <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-green-100 px-5 py-4">
          <p className="text-[13px] font-semibold text-green-800 mb-2">Sheets updated successfully</p>
          <div className="grid grid-cols-2 gap-6">
            <div>
              <p className="text-[12px] font-medium text-foreground mb-1">
                Load Board — {resyncResult.loadBoard.written} added, {resyncResult.loadBoard.updated} updated
              </p>
              {Object.entries(resyncResult.loadBoard.tabs).map(([tab, counts]) => (
                <p key={tab} className="text-[11px] text-muted pl-2">
                  {tab}: {counts.written} added, {counts.updated} updated
                </p>
              ))}
            </div>
            <div>
              <p className="text-[12px] font-medium text-foreground mb-1">
                Master List — {resyncResult.masterList.written} added, {resyncResult.masterList.updated} updated
              </p>
              {Object.entries(resyncResult.masterList.tabs).map(([tab, counts]) => (
                <p key={tab} className="text-[11px] text-muted pl-2">
                  {tab}: {counts.written} added, {counts.updated} updated
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
      {actionError && (
        <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-red-100 px-5 py-4">
          <p className="text-[13px] font-semibold text-red-700">{actionError}</p>
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex gap-1">
        {FILTER_TABS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`text-[13px] font-medium px-3 py-1.5 rounded-lg transition-colors ${
              filter === key
                ? 'bg-gray-900 text-white'
                : 'text-muted hover:text-foreground hover:bg-white'
            }`}
          >
            {label}
            {key !== 'all' && (
              <span className={`ml-1.5 text-[11px] ${filter === key ? 'opacity-70' : 'opacity-60'}`}>
                {initialBatches.filter((b) => b.status === key).length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Batch list */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] px-5 py-12 text-center">
          <p className="text-[14px] text-muted">No batches to show</p>
        </div>
      ) : (
        filtered.map((batch) => (
          <div
            key={batch.id}
            className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] overflow-hidden"
          >
            {/* Batch header row */}
            <div className="flex items-center gap-4 px-5 py-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[14px] font-semibold text-foreground truncate">
                    {batch.subject || '(no subject)'}
                  </span>
                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_COLOR[batch.status]}`}>
                    {STATUS_LABEL[batch.status]}
                  </span>
                  {syncingId === batch.id && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-blue-600">
                      <Loader2 size={11} className="animate-spin" /> syncing…
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-muted mt-0.5">
                  {batch.sender} · {new Date(batch.receivedAt).toLocaleString()} ·{' '}
                  <span className="font-medium text-foreground">{batch.containerCount} containers</span> · {batch.sourceFormat}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setExpandedId(expandedId === batch.id ? null : batch.id)}
                  className="flex items-center gap-1 text-[12px] font-medium text-muted hover:text-foreground px-2.5 py-1.5 rounded-lg border border-gray-200 hover:border-gray-300 transition-colors"
                >
                  {expandedId === batch.id ? 'Hide' : 'View'}
                  <ChevronDown
                    size={13}
                    className={`transition-transform ${expandedId === batch.id ? 'rotate-180' : ''}`}
                  />
                </button>
                {batch.status === 'pending_review' && (
                  <>
                    <button
                      onClick={() => approve(batch.id)}
                      disabled={isPending || syncingId === batch.id}
                      className="text-[12px] font-medium bg-blue-600 text-white px-3 py-1.5 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
                    >
                      Approve → Sheets
                    </button>
                    {confirmReject === batch.id ? (
                      <span className="flex items-center gap-2 text-[12px]">
                        <span className="text-amber-700">Sure?</span>
                        <button
                          onClick={() => reject(batch.id)}
                          disabled={isPending}
                          className="font-medium text-red-600 hover:text-red-800 underline disabled:opacity-50"
                        >
                          Confirm
                        </button>
                        <button
                          onClick={() => setConfirmReject(null)}
                          className="text-muted hover:text-foreground"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setConfirmReject(batch.id)}
                        disabled={isPending}
                        className="text-[12px] font-medium text-red-600 hover:text-red-700 px-2.5 py-1.5 rounded-lg border border-red-200 hover:border-red-300 transition-colors disabled:opacity-50"
                      >
                        Reject
                      </button>
                    )}
                  </>
                )}
                {batch.status === 'approved' && (
                  <div className="flex items-center gap-2">
                    {batch.sheetsWrittenAt && (
                      <span className="text-[11px] text-muted">
                        {new Date(batch.sheetsWrittenAt).toLocaleString()}
                      </span>
                    )}
                    <button
                      onClick={() => resync(batch.id)}
                      disabled={isPending}
                      className="flex items-center gap-1.5 text-[12px] font-medium text-blue-600 hover:text-blue-700 px-2.5 py-1.5 rounded-lg border border-blue-200 hover:border-blue-300 disabled:opacity-50 transition-colors"
                    >
                      <RefreshCw size={12} />
                      Re-sync to Sheets
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Container table */}
            {expandedId === batch.id && (
              <div className="border-t border-background overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-background">
                      {['Container #', 'Destination', 'ETA', 'SSL', 'Size', 'BL #', 'PO #', 'Free Days', 'Terminal'].map((h) => (
                        <th key={h} className="text-left px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.5px] text-muted whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {batch.containers.map((c, i) => (
                      <tr key={i} className="border-b border-background last:border-0 hover:bg-background">
                        <td className="px-4 py-2.5 font-mono text-[13px] font-medium text-foreground whitespace-nowrap">{c.containerNumber}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground whitespace-nowrap">{c.destination || '—'}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground whitespace-nowrap">{c.eta || '—'}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground whitespace-nowrap">{c.sslLine || '—'}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground whitespace-nowrap">{c.size || '—'}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground whitespace-nowrap">{c.bl || '—'}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground whitespace-nowrap">{c.po || '—'}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground text-center">{c.freeDays ?? '—'}</td>
                        <td className="px-4 py-2.5 text-[13px] text-foreground whitespace-nowrap">{c.terminal || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  )
}
