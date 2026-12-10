'use client'

import { useRef, useState, useTransition } from 'react'
import { desktopApi } from '@/lib/desktop-bridge'
import { MAX_PDF_BYTES, MAX_PDF_LABEL } from '@/lib/brand-kit/limits'

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

type Status = 'idle' | 'ready' | 'working' | 'preview' | 'done' | 'error'

type Preview = {
  markdown: string
  sourceExtract: string
  sourceName: string
  downloadName: string
  pageCount: number
  warnings: string[]
}

export function BrandKitForm({
  hasKey,
  onNeedKey,
}: {
  hasKey: boolean
  onNeedKey: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [savedPath, setSavedPath] = useState<string | null>(null)
  const [meta, setMeta] = useState<{ pages?: string; files?: string } | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [isPending, startTransition] = useTransition()

  function acceptFile(next: File | null | undefined) {
    setMessage(null)
    setMeta(null)
    setSavedPath(null)
    setPreview(null)
    if (!next) {
      setFile(null)
      setStatus('idle')
      return
    }
    if (next.type && next.type !== 'application/pdf' && !next.name.toLowerCase().endsWith('.pdf')) {
      setFile(null)
      setStatus('error')
      setMessage('Please choose a PDF file.')
      return
    }
    if (next.size > MAX_PDF_BYTES) {
      setFile(null)
      setStatus('error')
      setMessage(`PDF must be ${MAX_PDF_LABEL} or smaller.`)
      return
    }
    setFile(next)
    setStatus('ready')
  }

  function onGenerate() {
    if (!file) return
    if (!hasKey) {
      setStatus('error')
      setMessage('Add your AI key before building a kit. The key stays on this Mac.')
      onNeedKey()
      return
    }
    startTransition(async () => {
      setStatus('working')
      setMessage(null)
      setSavedPath(null)
      try {
        const body = new FormData()
        body.set('file', file)
        const res = await fetch('/api/brand-kit', { method: 'POST', body })
        const data = (await res.json().catch(() => null)) as {
          error?: string
          markdown?: string
          sourceExtract?: string
          sourceName?: string
          downloadName?: string
          pageCount?: number
          warnings?: string[]
          unreadPages?: number[]
        } | null
        if (!res.ok) {
          throw new Error(data?.error || 'Brand Kit could not build a kit from that PDF.')
        }
        if (!data?.markdown) {
          throw new Error('Brand Kit did not return a kit to review.')
        }
        const warnings = [...(data.warnings ?? [])]
        if (data.unreadPages?.length) {
          warnings.unshift(
            data.unreadPages.length === 1
              ? `Page ${data.unreadPages[0]} could not be read. It is marked in the kit.`
              : `Pages ${data.unreadPages.join(', ')} could not be read. They are marked in the kit.`,
          )
        }
        setPreview({
          markdown: data.markdown,
          sourceExtract: data.sourceExtract || '',
          sourceName: data.sourceName || file.name,
          downloadName: data.downloadName || 'brand-kit.zip',
          pageCount: data.pageCount || 0,
          warnings,
        })
        setStatus('preview')
        setMessage(null)
      } catch (error) {
        setStatus('error')
        setMessage(error instanceof Error ? error.message : 'Something went wrong.')
      }
    })
  }

  function onSave() {
    if (!preview) return
    startTransition(async () => {
      setStatus('working')
      setMessage(null)
      try {
        const res = await fetch('/api/brand-kit/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceName: preview.sourceName,
            markdown: preview.markdown,
            sourceExtract: preview.sourceExtract,
            pageCount: preview.pageCount,
          }),
        })
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null
          throw new Error(data?.error || 'Brand Kit could not save the zip.')
        }
        const blob = await res.blob()
        const downloadName = preview.downloadName
        setMeta({ pages: String(preview.pageCount), files: '6' })
        const desktop = desktopApi()
        if (desktop) {
          const bytes = new Uint8Array(await blob.arrayBuffer())
          const saved = await desktop.saveZip({ filename: downloadName, bytes })
          if (saved.canceled || !saved.filePath) {
            setStatus('preview')
            setMessage('Save canceled. Your edits are still here.')
            return
          }
          setSavedPath(saved.filePath)
          setStatus('done')
          setMessage(`Saved ${saved.filePath}`)
          return
        }
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = downloadName
        document.body.appendChild(a)
        a.click()
        a.remove()
        URL.revokeObjectURL(url)
        setStatus('done')
        setMessage(`Downloaded ${downloadName}. Your browser chooses the folder, usually Downloads.`)
      } catch (error) {
        setStatus('preview')
        setMessage(error instanceof Error ? error.message : 'Something went wrong.')
      }
    })
  }

  const busy = status === 'working' || isPending

  if (preview && (status === 'preview' || status === 'done' || status === 'working' || status === 'error')) {
    return (
      <div className="brand-kit-panel">
        <p className="brand-kit-help">
          Read the kit and change a line if you need to. Saving also adds a short summary, a file
          you can paste into Claude or ChatGPT, and an AGENTS.md file for Cursor.
        </p>
        {preview.warnings.length ? (
          <ul className="brand-kit-warnings">
            {preview.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
        <label className="brand-kit-field">
          Brand kit
          <textarea
            className="brand-kit-editor"
            value={preview.markdown}
            spellCheck
            onChange={(event) =>
              setPreview({ ...preview, markdown: event.target.value })
            }
          />
        </label>
        <div className="brand-kit-actions">
          <button type="button" className="brand-kit-cta" disabled={busy || !preview.markdown.trim()} onClick={onSave}>
            {busy ? 'Saving…' : 'Save zip'}
          </button>
          <button
            type="button"
            className="brand-kit-ghost"
            disabled={busy}
            onClick={() => {
              setPreview(null)
              setStatus(file ? 'ready' : 'idle')
              setMessage(null)
              setSavedPath(null)
            }}
          >
            Back
          </button>
          {savedPath ? (
            <button
              type="button"
              className="brand-kit-ghost"
              onClick={() => {
                const desktop = desktopApi()
                if (desktop) void desktop.showInFolder(savedPath)
              }}
            >
              Show in Finder
            </button>
          ) : null}
        </div>
        {message ? (
          <p className={`brand-kit-status ${status === 'error' ? 'is-error' : 'is-ok'}`} role="status">
            {message}
          </p>
        ) : (
          <p className="brand-kit-status muted">
            {preview.pageCount ? `${preview.pageCount} pages in the PDF.` : 'Review the kit, then save it.'}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="brand-kit-panel">
      <button
        type="button"
        className={`brand-kit-drop ${dragOver ? 'is-over' : ''} ${file ? 'has-file' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragEnter={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={(e) => {
          e.preventDefault()
          setDragOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          acceptFile(e.dataTransfer.files?.[0])
        }}
        aria-label="Choose a brand PDF"
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(e) => acceptFile(e.target.files?.[0])}
        />
        <span className="brand-kit-drop-label">{file ? file.name : 'Drop a brand PDF'}</span>
        <span className="brand-kit-drop-hint">
          {file
            ? `${formatBytes(file.size)} — click to replace`
            : `or click to browse · text PDFs up to ${MAX_PDF_LABEL}`}
        </span>
      </button>

      <div className="brand-kit-actions">
        <button type="button" className="brand-kit-cta" disabled={!file || busy} onClick={onGenerate}>
          {busy ? 'Reading the PDF…' : 'Build brand kit'}
        </button>
        {file ? (
          <button
            type="button"
            className="brand-kit-ghost"
            disabled={busy}
            onClick={() => {
              acceptFile(null)
              if (inputRef.current) inputRef.current.value = ''
            }}
          >
            Clear
          </button>
        ) : null}
        {savedPath ? (
          <button
            type="button"
            className="brand-kit-ghost"
            onClick={() => {
              const desktop = desktopApi()
              if (desktop) void desktop.showInFolder(savedPath)
            }}
          >
            Show in Finder
          </button>
        ) : null}
      </div>

      {message ? (
        <p className={`brand-kit-status ${status === 'error' ? 'is-error' : 'is-ok'}`} role="status">
          {message}
          {meta?.pages ? ` · ${meta.pages} page${meta.pages === '1' ? '' : 's'}` : ''}
          {meta?.files ? ` · ${meta.files} files` : ''}
        </p>
      ) : (
        <p className="brand-kit-status muted">
          {hasKey
            ? 'You will review the kit before it is saved. The save window starts in Downloads.'
            : 'Add your AI key first. Then drop a PDF and review the kit before you save it.'}
        </p>
      )}
    </div>
  )
}
