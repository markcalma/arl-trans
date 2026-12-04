import { getDashboardData } from '@/lib/db'
import { AutoRefresh } from '@/components/AutoRefresh'
import { ClientDate } from '@/components/ClientDate'
import { LFDDonutChart } from '@/components/LFDDonutChart'
import { LocationBarChart } from '@/components/LocationBarChart'
import { WeeklyArrivalsTable } from '@/components/WeeklyArrivalsTable'
import { Package, Ship, TrendingDown } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export const dynamic = 'force-dynamic'

function StatCard({
  icon: Icon, label, value, color,
}: {
  icon: LucideIcon
  label: string
  value: number
  color: 'blue' | 'green' | 'red'
}) {
  const styles = {
    blue:  { bg: 'bg-blue-50',    border: 'border-blue-200',    text: 'text-blue-600',    num: 'text-blue-900'    },
    green: { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-600', num: 'text-emerald-900' },
    red:   { bg: 'bg-red-50',     border: 'border-red-200',     text: 'text-red-600',     num: 'text-red-900'     },
  }
  const s = styles[color]
  return (
    <div className={`${s.bg} border ${s.border} rounded-2xl px-6 py-5 flex items-center gap-4`}>
      <Icon size={22} className={s.text} />
      <div>
        <p className={`text-4xl font-bold tabular-nums leading-none ${s.num}`}>{value}</p>
        <p className={`text-sm font-medium mt-1.5 ${s.text}`}>{label}</p>
      </div>
    </div>
  )
}

export default async function DashboardPage() {
  const data = getDashboardData()

  const totalLFD = data.lfdExpired.length + data.lfdUrgent.length + data.lfdSoon.length + data.lfdSafe.length + data.lfdUnknown.length
  const lfdCritical = data.lfdExpired.length + data.lfdUrgent.length

  const todayStr = new Date().toISOString().slice(0, 10)
  const arrivingToday = data.weeklyArrivals.find((g) => g.date === todayStr)?.containers.length ?? 0


  const toRow = (c: { containerNumber: string; lfd?: string; destination: string }) => ({
    containerNumber: c.containerNumber,
    lfd: c.lfd ?? '',
    destination: c.destination,
  })

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      <AutoRefresh />

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">Operations Overview</h1>
        <p className="text-sm text-muted mt-0.5"><ClientDate /></p>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-3 gap-4">
        <StatCard icon={Package}      label="Active Containers"    value={totalLFD}    color="blue"  />
        <StatCard icon={Ship}         label="Arriving Today"       value={arrivingToday} color={arrivingToday > 0 ? 'green' : 'blue'} />
        <StatCard icon={TrendingDown} label="Past Due / Due Today" value={lfdCritical}  color={lfdCritical > 0 ? 'red' : 'green'} />
      </div>

      {/* LFD Deadlines — clickable buckets */}
      {totalLFD > 0 && (
        <LFDDonutChart
          expired={data.lfdExpired.length}
          urgent={data.lfdUrgent.length}
          soon={data.lfdSoon.length}
          safe={data.lfdSafe.length}
          unknown={data.lfdUnknown.length}
          expiredContainers={data.lfdExpired.map(toRow)}
          urgentContainers={data.lfdUrgent.map(toRow)}
          soonContainers={data.lfdSoon.map(toRow)}
          safeContainers={data.lfdSafe.map(toRow)}
          unknownContainers={data.lfdUnknown.map(toRow)}
        />
      )}

      {/* Containers by Location */}
      {data.locationSummary.length > 0 && (
        <LocationBarChart locations={data.locationSummary} />
      )}

      {/* Arriving This Week — collapsible */}
      <WeeklyArrivalsTable groups={data.weeklyArrivals} />

      {/* Empty state */}
      {totalLFD === 0 && data.weeklyArrivals.length === 0 && (
        <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] px-6 py-20 text-center">
          <Package size={40} className="text-muted mx-auto mb-4" />
          <p className="text-base font-semibold text-foreground">No data yet</p>
          <p className="text-sm text-muted mt-1">
            Send a water report or delivery order email to get started.
          </p>
        </div>
      )}
    </div>
  )
}
