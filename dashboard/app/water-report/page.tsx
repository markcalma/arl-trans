import { getAllWF1Batches } from '@/lib/db'
import { WF1BatchList } from '@/components/WF1BatchList'
import { AutoRefresh } from '@/components/AutoRefresh'

export const dynamic = 'force-dynamic'

export default async function WaterReportPage() {
  const batches = getAllWF1Batches()
  const pendingCount = batches.filter((b) => b.status === 'pending_review').length

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      <AutoRefresh />

      <div>
        <h1 className="text-2xl font-bold text-foreground tracking-tight">Water Reports</h1>
        <p className="text-sm text-muted mt-0.5">
          Review incoming Amercare and Team Three reports before writing to Google Sheets
        </p>
      </div>

      <div>
        {pendingCount > 0 ? (
          <span className="inline-flex text-sm font-medium text-yellow-700 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-1">
            {pendingCount} report{pendingCount !== 1 ? 's' : ''} waiting for approval
          </span>
        ) : (
          <span className="text-sm text-muted">No reports pending approval</span>
        )}
      </div>

      <WF1BatchList initialBatches={batches} />
    </div>
  )
}
