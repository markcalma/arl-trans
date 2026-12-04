'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export function AutoRefresh() {
  const router = useRouter()
  useEffect(() => {
    const es = new EventSource('/api/events')
    es.onmessage = (e) => {
      if (e.data === 'refresh') router.refresh()
    }
    return () => es.close()
  }, [router])
  return null
}
