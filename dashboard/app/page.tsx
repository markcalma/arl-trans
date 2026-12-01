import Link from 'next/link'
import { getDashboardData } from '@/lib/db'
import { AutoRefresh } from '@/components/AutoRefresh'
import { LFDDonutChart } from '@/components/LFDDonutChart'
import { LocationBarChart } from '@/components/LocationBarChart'
import { AlertTriangle, FileCheck, Clock, Package } from 'lucide-react'

export const dynamic = 'force-dynamic'

function formatDate(dateStr: string) {
  return new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'long', month: 'short', day: 'numeric',
  })
}

export default async function DashboardPage() {
  const data = getDashboardData()

  const totalLFD = data.lfdExpired.length + data.lfdUrgent.length + data.lfdSoon.length + data.lfdSafe.length
  const hasActions = data.pendingWF1Count > 0 || data.pendingDOCount > 0 || data.readyDOCount > 0

  const expiredContainers = data.lfdExpired.map((c) => ({
    containerNumber: c.containerNumber,
    lfd: c.lfd ?? '',
    destination: c.destination,
  }))
  const urgentContainers = data.lfdUrgent.map((c) => ({
    containerNumber: c.containerNumber,
    lfd: c.lfd ?? '',
    destination: c.destination,
  }))

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      <AutoRefresh />

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Dashboard</h1>
          <p className="text-sm text-muted mt-0.5">Auto-refreshes every 30 seconds</p>
        </div>
        {totalLFD > 0 && (
          <div className="flex items-center gap-2 bg-white rounded-xl px-4 py-3 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
            <Package size={18} className="text-muted" />
            <span className="text-2xl font-bold text-foreground tabular-nums">{totalLFD}</span>
            <span className="text-sm text-muted">containers tracked</span>
          </div>
        )}
      </div>

      {/* Action Needed */}
      {hasActions && (
        <section>
          <h2 className="text-base font-bold text-foreground uppercase tracking-wide mb-3">
            Action Needed
          </h2>
          <div className="space-y-2">
            {data.pendingWF1Count > 0 && (
              <Link
                href="/water-report"
                className="flex items-center gap-4 bg-amber-50 border border-amber-200 rounded-xl px-6 py-5 hover:bg-amber-100 transition-colors group"
              >
                <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                  <Clock size={20} className="text-amber-700" />
                </div>
                <div className="flex-1">
                  <p className="text-base font-bold text-amber-900">
                    {data.pendingWF1Count} water report{data.pendingWF1Count !== 1 ? 's' : ''} waiting for Gary&apos;s approval
                  </p>
                  <p className="text-sm text-amber-700 mt-0.5">Review and approve → updates the Load Board in Google Sheets</p>
                </div>
                <span className="text-sm font-semibold text-amber-700 group-hover:underline shrink-0">
                  Go to Water Reports →
                </span>
              </Link>
            )}
            {data.pendingDOCount > 0 && (
              <Link
                href="/wf-do"
                className="flex items-center gap-4 bg-blue-50 border border-blue-200 rounded-xl px-6 py-5 hover:bg-blue-100 transition-colors group"
              >
                <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} className="text-blue-700" />
                </div>
                <div className="flex-1">
                  <p className="text-base font-bold text-blue-900">
                    {data.pendingDOCount} delivery order{data.pendingDOCount !== 1 ? 's' : ''} waiting to be redacted
                  </p>
                  <p className="text-sm text-blue-700 mt-0.5">Open the redaction editor and black out the sensitive fields</p>
                </div>
                <span className="text-sm font-semibold text-blue-700 group-hover:underline shrink-0">
                  Go to DO Redaction →
                </span>
              </Link>
            )}
            {data.readyDOCount > 0 && (
              <Link
                href="/wf-do"
                className="flex items-center gap-4 bg-emerald-50 border border-emerald-200 rounded-xl px-6 py-5 hover:bg-emerald-100 transition-colors group"
              >
                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
                  <FileCheck size={20} className="text-emerald-700" />
                </div>
                <div className="flex-1">
                  <p className="text-base font-bold text-emerald-900">
                    {data.readyDOCount} delivery order{data.readyDOCount !== 1 ? 's' : ''} ready to send to carrier
                  </p>
                  <p className="text-sm text-emerald-700 mt-0.5">Redaction done — mark as sent after emailing to the carrier</p>
                </div>
                <span className="text-sm font-semibold text-emerald-700 group-hover:underline shrink-0">
                  Go to DO Redaction →
                </span>
              </Link>
            )}
          </div>
        </section>
      )}

      {/* LFD Donut Chart */}
      {totalLFD > 0 && (
        <LFDDonutChart
          expired={data.lfdExpired.length}
          urgent={data.lfdUrgent.length}
          soon={data.lfdSoon.length}
          safe={data.lfdSafe.length}
          expiredContainers={expiredContainers}
          urgentContainers={urgentContainers}
        />
      )}

      {/* Location Bar Chart */}
      {data.locationSummary.length > 0 && (
        <LocationBarChart locations={data.locationSummary} />
      )}

      {/* This Week's Arrivals */}
      {data.weeklyArrivals.length > 0 && (
        <section>
          <div className="flex items-baseline gap-2 mb-3">
            <h2 className="text-lg font-bold text-foreground">Containers Arriving This Week</h2>
            <span className="text-sm text-muted">
              — {data.weeklyArrivals.reduce((n, g) => n + g.containers.length, 0)} containers in the next 7 days
            </span>
          </div>
          <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] overflow-hidden">
            {data.weeklyArrivals.map(({ date, containers }, idx) => (
              <div key={date} className={idx > 0 ? 'border-t border-background' : ''}>
                <div className="px-6 py-3 bg-background flex items-center gap-3">
                  <span className="text-sm font-bold text-foreground">{formatDate(date)}</span>
                  <span className="text-xs bg-white border border-gray-200 rounded-full px-2.5 py-0.5 font-medium text-muted">
                    {containers.length} container{containers.length !== 1 ? 's' : ''}
                  </span>
                </div>
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-background">
                      {['Container #', 'Destination', 'Carrier', 'Free Days', 'Last Free Day'].map((h) => (
                        <th
                          key={h}
                          className="text-left px-6 py-2.5 text-xs font-bold uppercase tracking-wide text-muted whitespace-nowrap"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {containers.map((c, i) => (
                      <tr key={i} className="border-b border-background last:border-0 hover:bg-background">
                        <td className="px-6 py-3 font-mono text-sm font-bold text-foreground whitespace-nowrap">
                          {c.containerNumber}
                        </td>
                        <td className="px-6 py-3 text-sm text-foreground whitespace-nowrap">{c.destination || '—'}</td>
                        <td className="px-6 py-3 text-sm text-foreground whitespace-nowrap">{c.sslLine || '—'}</td>
                        <td className="px-6 py-3 text-sm text-foreground text-center">{c.freeDays ?? '—'}</td>
                        <td className="px-6 py-3 text-sm font-medium text-foreground whitespace-nowrap">{c.lfd || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Empty state */}
      {!hasActions && totalLFD === 0 && data.weeklyArrivals.length === 0 && (
        <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] px-6 py-20 text-center">
          <Package size={40} className="text-muted mx-auto mb-4" />
          <p className="text-base font-medium text-foreground">No data yet</p>
          <p className="text-sm text-muted mt-1">Send a water report or delivery order to get started.</p>
        </div>
      )}
    </div>
  )
}
