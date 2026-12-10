'use client'

import { useCallback, useEffect, useState } from 'react'
import { BrandKitForm } from './brand-kit-form'
import { DesktopUpdateButton } from './desktop-update-button'
import { SettingsPanel } from './settings-panel'
import { desktopApi, loadKeyStatus, type KeyStatus } from '@/lib/desktop-bridge'

export function BrandKitApp() {
  const [status, setStatus] = useState<KeyStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [version, setVersion] = useState<string | null>(null)

  const refresh = useCallback(() => {
    let cancelled = false
    loadKeyStatus()
      .then((next) => {
        if (cancelled) return
        setStatus(next)
        setLoadError(null)
        if (!next.hasKey) setSettingsOpen(true)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setLoadError(error instanceof Error ? error.message : 'Could not open Brand Kit.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => refresh(), [refresh])

  useEffect(() => {
    const desktop = desktopApi()
    if (!desktop) return
    void desktop.getVersion().then(setVersion).catch(() => undefined)
    return desktop.onOpenSettings(() => setSettingsOpen(true))
  }, [])

  const needsKey = status ? !status.hasKey : true
  const showSettings = needsKey || settingsOpen

  return (
    <main className="brand-kit-page">
      <div className="brand-kit-atmosphere" aria-hidden />
      <div className="brand-kit-shell">
        <nav className="brand-kit-nav">
          <button type="button" className="brand-kit-text-button" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
          <DesktopUpdateButton />
        </nav>

        <header className="brand-kit-hero">
          <h1 className="brand-kit-brand">Brand Kit</h1>
          <p className="brand-kit-kicker">From a PDF to a Markdown kit</p>
          <p className="brand-kit-lede">
            Drop in a brand PDF. Brand Kit reads columns, tables, and picture pages, then
            gives you one kit you can check before you save it.
          </p>
        </header>

        {loadError ? (
          <p className="brand-kit-status is-error" role="alert">
            {loadError}
          </p>
        ) : null}

        {!status && !loadError ? <p className="brand-kit-status muted">Opening Brand Kit…</p> : null}

        {status && showSettings ? (
          <SettingsPanel
            status={status}
            onChanged={() => {
              const desktop = desktopApi()
              if (desktop) return
              setSettingsOpen(false)
              void refresh()
            }}
            onClose={needsKey ? undefined : () => setSettingsOpen(false)}
          />
        ) : null}

        {status ? (
          <BrandKitForm hasKey={status.hasKey} onNeedKey={() => setSettingsOpen(true)} />
        ) : null}

        {version ? <p className="brand-kit-version">Version {version}</p> : null}
      </div>
    </main>
  )
}
