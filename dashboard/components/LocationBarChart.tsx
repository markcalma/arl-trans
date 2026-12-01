'use client'

import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, LabelList,
} from 'recharts'

interface Props {
  locations: { location: string; count: number }[]
}

const BAR_COLORS = ['#2563eb', '#3b82f6', '#60a5fa', '#93c5fd', '#bfdbfe', '#dbeafe']

export function LocationBarChart({ locations }: Props) {
  if (locations.length === 0) return null

  const barHeight = 44
  const chartHeight = Math.max(locations.length * barHeight + 16, 120)

  return (
    <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] p-6">
      <div className="flex items-baseline gap-2 mb-6">
        <h2 className="text-lg font-bold text-foreground">Containers by Location</h2>
        <span className="text-sm text-muted">— total active containers per destination</span>
      </div>

      <ResponsiveContainer width="100%" height={chartHeight}>
        <BarChart
          layout="vertical"
          data={locations}
          margin={{ top: 0, right: 48, left: 0, bottom: 0 }}
          barSize={28}
          barCategoryGap="30%"
        >
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="location"
            width={130}
            tick={{ fontSize: 14, fill: '#1C1C1E', fontWeight: 600 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: '#F2F2F7' }}
            formatter={(value) => [`${value} containers`, 'Total']}
            contentStyle={{ fontSize: '13px', borderRadius: '8px', border: '1px solid #E5E5EA' }}
          />
          <Bar dataKey="count" radius={[0, 8, 8, 0]}>
            <LabelList
              dataKey="count"
              position="right"
              style={{ fontSize: '14px', fontWeight: 700, fill: '#1C1C1E' }}
            />
            {locations.map((_, i) => (
              <Cell key={i} fill={BAR_COLORS[Math.min(i, BAR_COLORS.length - 1)]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
