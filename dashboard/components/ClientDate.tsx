'use client'

import { useState, useEffect } from 'react'

export function ClientDate() {
  const [label, setLabel] = useState('')

  useEffect(() => {
    setLabel(new Date().toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    }))
  }, [])

  return <>{label}</>
}
