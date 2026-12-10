'use strict'

const { spawn } = require('node:child_process')
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')

const ROOT = path.join(__dirname, '..')
const DEFAULT_PORT = Number(process.env.BRAND_KIT_PORT || 3847)
const READY_PATH = '/api/status'

function appUrl(port = DEFAULT_PORT) {
  return `http://127.0.0.1:${port}/`
}

function probe(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: READY_PATH, timeout: 1500 },
      (res) => {
        res.resume()
        resolve(Boolean(res.statusCode && res.statusCode < 500))
      },
    )
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function waitForServer(port, { timeoutMs = 120_000 } = {}) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await probe(port)) return true
    await new Promise((r) => setTimeout(r, 400))
  }
  return false
}

async function waitForPortToClose(port, timeoutMs = 15_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (!(await probe(port))) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  return false
}

/** pdfjs holds a large deck in memory. Give the local server room for a big PDF. */
function withPdfHeap(env) {
  const existing = env.NODE_OPTIONS || ''
  if (existing.includes('max-old-space-size')) return env
  return {
    ...env,
    NODE_OPTIONS: `${existing} --max-old-space-size=8192`.trim(),
  }
}

function devNodeBinary() {
  const candidates = [process.env.NODE_BINARY, process.env.npm_node_execpath].filter(Boolean)
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate
    } catch {
      /* ignore */
    }
  }
  return 'node'
}

/**
 * The packaged app runs the local engine with its own binary (ELECTRON_RUN_AS_NODE).
 * People do not need Node installed. The Helper.app binary does not reliably
 * honor that mode, so we use the main executable.
 */
function packagedNodeBinary() {
  return process.execPath
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
      resolve()
    }, 8_000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    try {
      child.kill('SIGTERM')
    } catch {
      clearTimeout(timer)
      resolve()
    }
  })
}

/**
 * Start the local Next engine.
 * Dev uses whatever `node` is on PATH. The packaged app uses its own binary,
 * never a path from a particular machine.
 */
async function ensureServer({ envForChild } = {}) {
  const { app } = require('electron')
  const port = DEFAULT_PORT

  if (await probe(port)) {
    throw new Error(
      'Brand Kit is already running, or something else is using its port. Quit other copies and open Brand Kit again.',
    )
  }

  const base = typeof envForChild === 'function' ? envForChild({ ...process.env }) : { ...process.env }
  delete base.ELECTRON_RUN_AS_NODE
  const env = withPdfHeap({
    ...base,
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    BROWSER: 'none',
    BRAND_KIT_DESKTOP: '1',
    ...(app.isPackaged ? { NODE_ENV: 'production' } : {}),
  })

  let command
  let args
  let cwd
  let useElectronNode = false

  if (!app.isPackaged) {
    command = devNodeBinary()
    args = [
      path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next'),
      'dev',
      '--port',
      String(port),
    ]
    cwd = ROOT
  } else {
    const standaloneDir = path.join(process.resourcesPath, 'next')
    const serverJs = path.join(standaloneDir, 'server.js')
    if (!fs.existsSync(serverJs)) {
      throw new Error('The packaged Brand Kit engine is missing. Download the app again.')
    }
    command = packagedNodeBinary()
    args = [serverJs]
    cwd = standaloneDir
    useElectronNode = true
  }

  const child = spawn(command, args, {
    cwd,
    env: useElectronNode ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let childExit = null
  const stderrChunks = []

  child.stdout?.on('data', (buf) => {
    process.stdout.write(`[brand-kit] ${buf}`)
  })
  child.stderr?.on('data', (buf) => {
    stderrChunks.push(Buffer.from(buf))
    process.stderr.write(`[brand-kit] ${buf}`)
  })
  child.on('error', (err) => {
    childExit = { error: err?.message || String(err) }
  })
  child.on('exit', (code, signal) => {
    childExit = { code, signal }
  })

  const ready = await waitForServer(port, { timeoutMs: app.isPackaged ? 45_000 : 120_000 })
  if (!ready) {
    await stopChild(child)
    const stderr = Buffer.concat(stderrChunks).toString('utf8').trim().slice(-2000)
    const exitHint = childExit?.error
      ? `The local engine failed to start (${childExit.error}).`
      : childExit
        ? 'The local engine stopped before it was ready.'
        : 'The local engine did not start in time.'
    throw new Error(stderr ? `${exitHint}\n\n${stderr}` : exitHint)
  }

  return { port, url: appUrl(port), child }
}

module.exports = {
  DEFAULT_PORT,
  appUrl,
  ensureServer,
  probe,
  stopChild,
  waitForPortToClose,
}
