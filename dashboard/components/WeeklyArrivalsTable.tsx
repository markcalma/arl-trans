'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

interface Container {
  containerNumber: string
  destination: string
  sslLine: string
  freeDays: number | null
  lfd?: string
}

interface Group {
  date: string
  containers: Container[]
}

function formatGroupDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00')
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayStr = today.toISOString().slice(0, 10)
  const tomorrowStr = new Date(today.getTime() + 86400000).toISOString().slice(0, 10)
  const label = d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
  if (dateStr === todayStr) return `Today  —  ${label}`
  if (dateStr === tomorrowStr) return `Tomorrow  —  ${label}`
  return label
}

export function WeeklyArrivalsTable({ groups }: { groups: Group[] }) {
  const [openDays, setOpenDays] = useState<Set<string>>(new Set())
  const total = groups.reduce((n, g) => n + g.containers.length, 0)
  const allOpen = groups.length > 0 && openDays.size >= groups.length

  function toggleAll() {
    if (allOpen) setOpenDays(new Set())
    else setOpenDays(new Set(groups.map((g) => g.date)))
  }

  function toggle(date: string) {
    setOpenDays((prev) => {
      const next = new Set(prev)
      if (next.has(date)) next.delete(date)
      else next.add(date)
      return next
    })
  }

  if (groups.length === 0) return null

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-lg font-bold text-foreground">Arriving This Week</h2>
          <span className="text-sm text-muted">
            — {total} container{total !== 1 ? 's' : ''} in the next 7 days
          </span>
        </div>
        <button
          onClick={toggleAll}
          className="text-sm font-semibold text-blue-600 hover:underline"
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] overflow-hidden">
        {groups.map(({ date, containers }, idx) => {
          const isOpen = openDays.has(date)
          return (
            <div key={date} className={idx > 0 ? 'border-t border-background' : ''}>
              {/* Clickable day header */}
              <button
                onClick={() => toggle(date)}
                className="w-full flex items-center gap-3 px-6 py-4 bg-background hover:bg-gray-100 transition-colors text-left"
              >
                {isOpen
                  ? <ChevronDown size={15} className="text-muted shrink-0" />
                  : <ChevronRight size={15} className="text-muted shrink-0" />
                }
                <span className="text-sm font-bold text-foreground flex-1">
                  {formatGroupDate(date)}
                </span>
                <span className="text-xs bg-white border border-gray-200 rounded-full px-2.5 py-0.5 font-semibold text-muted">
                  {containers.length} container{containers.length !== 1 ? 's' : ''}
                </span>
              </button>

              {/* Expanded table */}
              {isOpen && (
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-t border-gray-100">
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
                        <td className="px-6 py-3 text-sm text-foreground whitespace-nowrap">
                          {c.destination || '—'}
                        </td>
                        <td className="px-6 py-3 text-sm text-foreground whitespace-nowrap">
                          {c.sslLine || '—'}
                        </td>
                        <td className="px-6 py-3 text-sm text-foreground text-center">
                          {c.freeDays ?? '—'}
                        </td>
                        <td className="px-6 py-3 text-sm font-semibold text-foreground whitespace-nowrap">
                          {c.lfd || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
