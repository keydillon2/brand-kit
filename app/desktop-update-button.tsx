'use client'

import { useState, useSyncExternalStore } from 'react'
import { desktopApi } from '@/lib/desktop-bridge'

function subscribe() {
  return () => {}
}

function desktopPresent() {
  return Boolean(desktopApi())
}

function desktopAbsent() {
  return false
}

export function DesktopUpdateButton() {
  const ready = useSyncExternalStore(subscribe, desktopPresent, desktopAbsent)
  const [busy, setBusy] = useState(false)

  if (!ready) return null
  const desktop = desktopApi()
  if (!desktop) return null

  return (
    <button
      type="button"
      className="brand-kit-update"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void desktop.checkForUpdates().finally(() => setBusy(false))
      }}
    >
      {busy ? 'Checking…' : 'Check for updates'}
    </button>
  )
}
