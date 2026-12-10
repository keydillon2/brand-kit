'use client'

import { useState } from 'react'
import { desktopApi, type KeyProvider, type KeyStatus } from '@/lib/desktop-bridge'

const KEY_LINKS: Record<KeyProvider, { href: string; label: string }> = {
  openai: {
    href: 'https://platform.openai.com/api-keys',
    label: 'Get an OpenAI key',
  },
  anthropic: {
    href: 'https://console.anthropic.com/settings/keys',
    label: 'Get an Anthropic key',
  },
}

function openLink(href: string) {
  const desktop = desktopApi()
  if (desktop) {
    void desktop.openExternal(href)
    return
  }
  window.open(href, '_blank', 'noopener,noreferrer')
}

export function SettingsPanel({
  status,
  onChanged,
  onClose,
}: {
  status: KeyStatus | null
  onChanged: () => void
  onClose?: () => void
}) {
  const desktop = desktopApi()
  const [provider, setProvider] = useState<KeyProvider>(status?.provider ?? 'openai')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState(status?.model ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const link = KEY_LINKS[provider]
  const inApp = Boolean(desktop)
  const replacing = Boolean(status?.hasKey)

  async function onSave() {
    if (!desktop) return
    setBusy(true)
    setError(null)
    try {
      await desktop.saveKey({
        provider,
        apiKey,
        model: model.trim() || undefined,
      })
      setApiKey('')
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that key.')
    } finally {
      setBusy(false)
    }
  }

  async function onClear() {
    if (!desktop) return
    const ok = window.confirm('Remove the saved key from this Mac?')
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      await desktop.clearKey()
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the key.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="brand-kit-settings" aria-labelledby="settings-title">
      <div className="brand-kit-settings-head">
        <h2 id="settings-title">{replacing ? 'Settings' : 'Add your AI key'}</h2>
        {onClose ? (
          <button type="button" className="brand-kit-ghost" onClick={onClose} disabled={busy}>
            Close
          </button>
        ) : null}
      </div>

      {inApp ? (
        <p className="brand-kit-help">
          Brand Kit uses your own key. It is saved in the macOS Keychain on this Mac, and you can
          change it here later. The PDF stays on this Mac. Its text is sent only to the provider
          you pick.
        </p>
      ) : (
        <p className="brand-kit-help">
          This browser session is for people working on the app. It does not save a key. Put{' '}
          <code>OPENAI_API_KEY</code> or <code>ANTHROPIC_API_KEY</code> in <code>.env.local</code>{' '}
          and restart, or run <code>npm run desktop</code> to use the Keychain.
          {status?.hasKey
            ? ` An ${status.provider === 'anthropic' ? 'Anthropic' : 'OpenAI'} key is already set in the environment.`
            : ' No key is set yet.'}
        </p>
      )}

      {inApp ? (
        <>
          {replacing ? (
            <p className="brand-kit-help">
              {status?.provider === 'anthropic' ? 'An Anthropic' : 'An OpenAI'} key is saved. Paste a
              new one to replace it.
            </p>
          ) : null}

          <label className="brand-kit-field">
            Provider
            <select
              value={provider}
              disabled={busy}
              onChange={(event) => setProvider(event.target.value as KeyProvider)}
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
            </select>
          </label>

          <label className="brand-kit-field">
            API key
            <input
              type="password"
              name="api-key"
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              disabled={busy}
              placeholder={replacing ? 'Paste a new key' : 'Paste your key'}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </label>

          <details className="brand-kit-advanced">
            <summary>Use a different model</summary>
            <label className="brand-kit-field">
              Model name
              <input
                type="text"
                name="model"
                autoComplete="off"
                spellCheck={false}
                value={model}
                disabled={busy}
                placeholder={provider === 'anthropic' ? 'claude-haiku-4-5-20251001' : 'gpt-4o-mini'}
                onChange={(event) => setModel(event.target.value)}
              />
            </label>
            <p className="brand-kit-help">Leave this blank to use the usual model.</p>
          </details>

          <p className="brand-kit-help">
            <button type="button" className="brand-kit-text-button" onClick={() => openLink(link.href)}>
              {link.label}
            </button>
          </p>

          {error ? (
            <p className="brand-kit-status is-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="brand-kit-actions">
            <button
              type="button"
              className="brand-kit-cta"
              disabled={busy || apiKey.trim().length === 0}
              onClick={() => void onSave()}
            >
              {busy ? 'Checking key…' : replacing ? 'Replace key' : 'Save key'}
            </button>
            {replacing ? (
              <button type="button" className="brand-kit-ghost" disabled={busy} onClick={() => void onClear()}>
                Remove key
              </button>
            ) : null}
          </div>
        </>
      ) : null}

      <p className="brand-kit-help">
        When a kit is ready, you choose where to save the zip. It starts in Downloads.
      </p>
    </section>
  )
}
