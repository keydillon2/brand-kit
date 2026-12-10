'use strict'

const { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { buildMenu } = require('./menu.cjs')
const { DEFAULT_PORT, ensureServer, probe, stopChild, waitForPortToClose } = require('./server.cjs')
const { checkForUpdates } = require('./updater.cjs')
const { childEnv, clearKey, readSettings, rememberSaveDirectory, saveKey, status } = require('./keystore.cjs')

app.setName('Brand Kit')

let mainWindow = null
let nextChild = null
let booting = false
let ipcRegistered = false
let serverOrigin = 'http://127.0.0.1:3847'

const ALLOWED_LINK_PREFIXES = [
  'https://platform.openai.com/',
  'https://console.anthropic.com/',
  'https://github.com/keydillon2/brand-kit',
]

function iconFile() {
  const icns = path.join(__dirname, 'icons', 'icon.icns')
  const png = path.join(__dirname, 'icons', 'icon.png')
  if (process.platform === 'darwin' && fs.existsSync(icns)) return icns
  return png
}

function logPath() {
  try {
    const dir = path.join(app.getPath('logs'))
    fs.mkdirSync(dir, { recursive: true })
    return path.join(dir, 'boot.log')
  } catch {
    return null
  }
}

function bootLog(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`
  process.stdout.write(line)
  const file = logPath()
  if (!file) return
  try {
    fs.appendFileSync(file, line)
  } catch {
    /* ignore */
  }
}

function allowedLink(url) {
  return ALLOWED_LINK_PREFIXES.some((prefix) => url === prefix.replace(/\/$/, '') || url.startsWith(prefix))
}

function createWindow() {
  const icon = nativeImage.createFromPath(iconFile())

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 880,
    minHeight: 640,
    title: 'Brand Kit',
    backgroundColor: '#f3efe6',
    show: false,
    autoHideMenuBar: true,
    icon: icon.isEmpty() ? undefined : icon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (process.platform === 'darwin' && !icon.isEmpty()) {
    app.dock?.setIcon(icon)
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (allowedLink(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(serverOrigin) || url.startsWith('data:')) return
    event.preventDefault()
    if (allowedLink(url)) void shell.openExternal(url)
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  void mainWindow.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(`<!doctype html>
<html><head><title>Brand Kit</title>
<style>
  html,body{margin:0;height:100%;background:#f3efe6;color:#141816;
  font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  display:grid;place-items:center}
  main{max-width:28rem;padding:2rem;text-align:center}
  h1{font-size:1.25rem;font-weight:600;margin:0 0 .5rem}
  p{margin:0;color:#5c645e}
</style></head>
<body><main>
  <h1>Brand Kit</h1>
  <p>Starting…</p>
</main></body></html>`),
  )
}

function openSettings() {
  if (!mainWindow) return
  mainWindow.show()
  mainWindow.focus()
  mainWindow.webContents.send('settings:open')
}

async function showBootError(err) {
  bootLog(`boot failed: ${err?.stack || err}`)
  try {
    await dialog.showMessageBox(mainWindow || undefined, {
      type: 'error',
      title: 'Brand Kit could not start',
      message: 'Brand Kit could not open.',
      detail:
        `${err?.message || String(err)}\n\n` +
        'Quit and open Brand Kit again. If you are running it from source, use npm run desktop.',
      buttons: ['OK'],
    })
  } catch {
    /* ignore dialog failures */
  }
}

function toBuffer(bytes) {
  if (Buffer.isBuffer(bytes)) return bytes
  if (bytes instanceof ArrayBuffer) return Buffer.from(bytes)
  if (ArrayBuffer.isView(bytes)) {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  if (Array.isArray(bytes)) return Buffer.from(bytes)
  throw new Error('Could not save the kit.')
}

function safeZipName(filename) {
  const base = path.basename(String(filename || 'brand-kit.zip'))
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+/, '') || 'brand-kit.zip'
  return cleaned.toLowerCase().endsWith('.zip') ? cleaned : `${cleaned}.zip`
}

function insideHome(filePath) {
  const home = path.resolve(app.getPath('home'))
  const resolved = path.resolve(String(filePath || ''))
  const relative = path.relative(home, resolved)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

async function startEngine() {
  const { url, child } = await ensureServer({
    envForChild: (base) => childEnv(base),
  })
  nextChild = child
  serverOrigin = new URL(url).origin
  bootLog(`engine ready on port ${DEFAULT_PORT}`)
  if (mainWindow) {
    await mainWindow.loadURL(url)
    mainWindow.show()
    mainWindow.focus()
  }
}

async function restartEngine() {
  const previous = nextChild
  nextChild = null
  if (previous) await stopChild(previous)
  const closed = await waitForPortToClose(DEFAULT_PORT)
  if (!closed || (await probe(DEFAULT_PORT))) {
    throw new Error('Brand Kit could not restart after saving the key. Quit the app and open it again.')
  }
  await startEngine()
}

function registerIpc() {
  if (ipcRegistered) return
  ipcRegistered = true

  ipcMain.handle('app:get-version', () => app.getVersion())
  ipcMain.handle('updater:check', () => checkForUpdates({ silent: false }))
  ipcMain.handle('settings:get', () => status())
  ipcMain.handle('settings:save-key', async (_event, input) => {
    const next = await saveKey(input || {})
    setTimeout(() => {
      restartEngine().catch((err) => {
        void showBootError(err)
      })
    }, 300)
    return next
  })
  ipcMain.handle('settings:clear-key', async () => {
    const next = clearKey()
    setTimeout(() => {
      restartEngine().catch((err) => {
        void showBootError(err)
      })
    }, 300)
    return next
  })
  ipcMain.handle('app:open-external', async (_event, url) => {
    if (typeof url === 'string' && allowedLink(url)) {
      await shell.openExternal(url)
    }
  })
  ipcMain.handle('file:save-zip', async (_event, payload) => {
    const filename = safeZipName(payload?.filename)
    const bytes = toBuffer(payload?.bytes)
    const settings = readSettings()
    const folder =
      settings.saveDirectory && fs.existsSync(settings.saveDirectory)
        ? settings.saveDirectory
        : app.getPath('downloads')
    const result = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Save brand kit',
      defaultPath: path.join(folder, filename),
      filters: [{ name: 'Zip archive', extensions: ['zip'] }],
    })
    if (result.canceled || !result.filePath) return { canceled: true }
    fs.writeFileSync(result.filePath, bytes)
    rememberSaveDirectory(path.dirname(result.filePath))
    bootLog(`saved kit (${bytes.length} bytes)`)
    return { canceled: false, filePath: result.filePath }
  })
  ipcMain.handle('file:show', async (_event, filePath) => {
    if (typeof filePath === 'string' && insideHome(filePath) && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath)
    }
  })
}

async function boot() {
  if (booting) return
  booting = true
  try {
    registerIpc()
    buildMenu({ openSettings })
    app.setAboutPanelOptions({
      applicationName: 'Brand Kit',
      applicationVersion: app.getVersion(),
      copyright: 'Copyright © Dillon Key',
    })
    if (!mainWindow) createWindow()
    await startEngine()
    if (app.isPackaged) {
      setTimeout(() => {
        void checkForUpdates({ silent: true })
      }, 8_000)
    }
  } finally {
    booting = false
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    boot().catch(async (err) => {
      await showBootError(err)
      app.quit()
    })
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      boot().catch(async (err) => {
        await showBootError(err)
      })
    } else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    if (nextChild) {
      try {
        nextChild.kill('SIGTERM')
      } catch {
        /* ignore */
      }
      nextChild = null
    }
  })
}
