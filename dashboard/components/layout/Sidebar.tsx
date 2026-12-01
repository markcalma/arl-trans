'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  FileText, LayoutDashboard, FileSpreadsheet, LogOut, Settings, Truck, WifiOff,
} from 'lucide-react'

const navItems = [
  { href: '/',              label: 'Dashboard',     sublabel: '',      icon: LayoutDashboard, countKey: null },
  { href: '/water-report',  label: 'Water Reports', sublabel: 'WF1',   icon: FileSpreadsheet, countKey: 'wf1Count' as const },
  { href: '/wf-do',         label: 'DO Redaction',  sublabel: 'WF-DO', icon: FileText,        countKey: 'doCount'  as const },
]

const systemItems = [
  { href: '/admin', label: 'Admin', icon: Settings },
]

export function Sidebar() {
  const pathname = usePathname()
  const router = useRouter()
  const [counts, setCounts] = useState<{ doCount: number; wf1Count: number } | null>(null)
  const [gmailConnected, setGmailConnected] = useState<boolean | null>(null)
  const [gmailEmail, setGmailEmail] = useState<string | null>(null)
  const [reconnecting, setReconnecting] = useState(false)

  useEffect(() => {
    async function fetchCounts() {
      try {
        const res = await fetch('/api/pending-counts')
        if (res.ok) setCounts(await res.json())
      } catch { /* ignore */ }
    }
    async function fetchGmail() {
      try {
        const res = await fetch('/api/auth/gmail/status')
        if (res.ok) {
          const data = await res.json()
          setGmailConnected(data.connected)
          setGmailEmail(data.email ?? null)
        }
      } catch { /* ignore */ }
    }

    fetchCounts()
    fetchGmail()
    const countsId = setInterval(fetchCounts, 30_000)
    const gmailId  = setInterval(fetchGmail,  60_000)
    return () => { clearInterval(countsId); clearInterval(gmailId) }
  }, [])

  if (pathname === '/login') return null

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.push('/login')
    router.refresh()
  }

  async function handleReconnect() {
    setReconnecting(true)
    try {
      const res = await fetch('/api/auth/gmail/connect')
      const data = await res.json()
      if (data.url) window.location.href = data.url
    } catch {
      setReconnecting(false)
    }
  }

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname.startsWith(href)

  return (
    <aside className="w-56 min-h-screen bg-gray-950 border-r border-gray-800 flex flex-col shrink-0">
      {/* Logo */}
      <div className="px-4 py-5 border-b border-gray-800 flex items-center gap-3">
        <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center shrink-0">
          <Truck size={16} className="text-white" />
        </div>
        <span className="text-sm font-semibold text-gray-100">ARL-Trans</span>
      </div>

      {/* Gmail disconnected banner — shown prominently above nav */}
      {gmailConnected === false && (
        <div className="mx-2 mt-3 bg-red-950 border border-red-800 rounded-xl px-3 py-3 space-y-2">
          <div className="flex items-center gap-2">
            <WifiOff size={13} className="text-red-400 shrink-0" />
            <p className="text-[12px] font-semibold text-red-300">Gmail disconnected</p>
          </div>
          <p className="text-[11px] text-red-500 leading-relaxed">
            New emails won&apos;t be processed until you reconnect.
          </p>
          <button
            onClick={handleReconnect}
            disabled={reconnecting}
            className="w-full text-[12px] font-semibold text-white bg-red-600 hover:bg-red-500 disabled:opacity-60 rounded-lg px-3 py-1.5 transition-colors"
          >
            {reconnecting ? 'Opening Google…' : 'Reconnect Gmail →'}
          </button>
        </div>
      )}

      {/* Nav */}
      <nav className="flex-1 px-2 py-4 space-y-5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-500 px-3 mb-2">
            Operations
          </p>
          <div className="space-y-0.5">
            {navItems.map(({ href, label, sublabel, icon: Icon, countKey }) => {
              const active = isActive(href)
              const count = countKey ? (counts?.[countKey] ?? 0) : 0
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                    active
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-400 hover:bg-gray-800 hover:text-gray-100'
                  }`}
                >
                  <div className="relative shrink-0">
                    <Icon size={15} />
                    {count > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-3.5 h-3.5 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center px-0.5 leading-none">
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  </div>
                  <span>{label}</span>
                  {sublabel && (
                    <span className={`ml-auto font-mono text-[10px] ${active ? 'text-blue-200' : 'text-gray-600'}`}>
                      {sublabel}
                    </span>
                  )}
                </Link>
              )
            })}
          </div>
        </div>

        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-500 px-3 mb-2">
            System
          </p>
          <div className="space-y-0.5">
            {systemItems.map(({ href, label, icon: Icon }) => {
              const active = isActive(href)
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                    active
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-400 hover:bg-gray-800 hover:text-gray-100'
                  }`}
                >
                  <Icon size={15} className="shrink-0" />
                  <span>{label}</span>
                </Link>
              )
            })}
          </div>
        </div>
      </nav>

      {/* Footer: Gmail status + Sign out */}
      <div className="px-2 py-3 border-t border-gray-800 space-y-1">
        {gmailConnected === true && (
          <div className="flex items-center gap-2 px-3 py-1.5">
            <span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
            <span className="text-[11px] text-gray-500 truncate">
              {gmailEmail ?? 'Gmail connected'}
            </span>
          </div>
        )}
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium text-gray-400 hover:bg-gray-800 hover:text-gray-100 transition-colors"
        >
          <LogOut size={15} className="shrink-0" />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  )
}
