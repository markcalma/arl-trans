'use client'

import { useState } from 'react'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts'
import { ChevronDown, ChevronRight } from 'lucide-react'

interface ContainerRow {
  containerNumber: string
  lfd: string
  destination: string
}

interface Props {
  expired: number
  urgent: number
  soon: number
  safe: number
  unknown: number
  expiredContainers: ContainerRow[]
  urgentContainers: ContainerRow[]
  soonContainers: ContainerRow[]
  safeContainers: ContainerRow[]
  unknownContainers: ContainerRow[]
}

const BUCKETS = [
  { key: 'expired', label: 'Past Due',          color: '#ef4444', bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200'    },
  { key: 'urgent',  label: 'Today or Tomorrow', color: '#f97316', bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  { key: 'soon',    label: '3–5 Days',          color: '#eab308', bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200' },
  { key: 'safe',    label: '6+ Days Safe',      color: '#22c55e', bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200'  },
  { key: 'unknown', label: 'No deadline set',   color: '#9ca3af', bg: 'bg-gray-50',   text: 'text-gray-600',   border: 'border-gray-200'   },
] as const

export function LFDDonutChart({
  expired, urgent, soon, safe, unknown,
  expiredContainers, urgentContainers, soonContainers, safeContainers, unknownContainers,
}: Props) {
  const [openBuckets, setOpenBuckets] = useState<Set<string>>(new Set())

  const counts: Record<string, number> = { expired, urgent, soon, safe, unknown }
  const containerMap: Record<string, ContainerRow[]> = {
    expired: expiredContainers,
    urgent:  urgentContainers,
    soon:    soonContainers,
    safe:    safeContainers,
    unknown: unknownContainers,
  }
  const total = expired + urgent + soon + safe + unknown

  const chartData = BUCKETS
    .map((b) => ({ name: b.label, value: counts[b.key], color: b.color }))
    .filter((d) => d.value > 0)

  if (total === 0) return null

  function toggle(key: string) {
    setOpenBuckets((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] p-6">
      <div className="flex items-baseline gap-2 mb-6">
        <h2 className="text-lg font-bold text-foreground">Free Storage Deadlines</h2>
        <span className="text-sm text-muted">— per-day charges start after this date</span>
      </div>

      <div className="flex flex-col md:flex-row gap-8">
        {/* Donut */}
        <div className="shrink-0 flex items-start justify-center">
          <div className="relative w-52 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={62}
                  outerRadius={90}
                  paddingAngle={2}
                  dataKey="value"
                  startAngle={90}
                  endAngle={-270}
                >
                  {chartData.map((entry, i) => (
                    <Cell key={i} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [`${value} containers`, name]}
                  contentStyle={{ fontSize: '13px', borderRadius: '8px', border: '1px solid #E5E5EA' }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-4xl font-bold text-foreground tabular-nums">{total}</span>
              <span className="text-xs text-muted mt-0.5">containers</span>
            </div>
          </div>
        </div>

        {/* Clickable bucket rows */}
        <div className="flex-1 space-y-2">
          {BUCKETS.map((b) => {
            const count = counts[b.key]
            const list = containerMap[b.key]
            const isOpen = openBuckets.has(b.key)

            return (
              <div key={b.key} className={`${b.bg} border ${b.border} rounded-xl overflow-hidden`}>
                <button
                  onClick={() => count > 0 && toggle(b.key)}
                  disabled={count === 0}
                  className={`w-full flex items-center justify-between px-5 py-3 transition-opacity ${count > 0 ? 'cursor-pointer hover:opacity-75' : 'cursor-default'}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: b.color }} />
                    <span className={`text-sm font-semibold ${b.text}`}>{b.label}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-3xl font-bold tabular-nums ${b.text}`}>{count}</span>
                    {count > 0 && (
                      isOpen
                        ? <ChevronDown size={15} className={b.text} />
                        : <ChevronRight size={15} className={b.text} />
                    )}
                  </div>
                </button>

                {isOpen && list.length > 0 && (
                  <div className={`border-t ${b.border} max-h-72 overflow-y-auto`}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-1 p-3">
                      {list.map((c) => (
                        <div
                          key={c.containerNumber}
                          className="flex items-center justify-between bg-white rounded-lg px-4 py-2.5"
                        >
                          <span className="font-mono text-sm font-semibold text-foreground">{c.containerNumber}</span>
                          <div className="flex items-center gap-3 text-sm">
                            <span className="text-muted">{c.destination}</span>
                            <span className={`font-semibold ${b.text}`}>{c.lfd ? `LFD ${c.lfd}` : '—'}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
