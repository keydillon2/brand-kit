'use strict'

/**
 * npm can leave Electron without its binary. This finishes the install, then
 * checks the binary exists. Set ELECTRON_SKIP_BINARY_DOWNLOAD=1 to skip it
 * (used by the Linux test job, which does not package the Mac app).
 */

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD === '1') {
  process.exit(0)
}

const electronRoot = path.join(__dirname, '..', '..', 'node_modules', 'electron')
if (!fs.existsSync(electronRoot)) {
  process.exit(0)
}

const dist = path.join(electronRoot, 'dist')
const pathTxt = path.join(electronRoot, 'path.txt')
const platformPath =
  process.platform === 'darwin'
    ? 'Electron.app/Contents/MacOS/Electron'
    : process.platform === 'win32'
      ? 'electron.exe'
      : 'electron'
const binary = path.join(dist, platformPath)

function ok() {
  return fs.existsSync(binary) && fs.statSync(binary).size > 0 && fs.existsSync(pathTxt)
}

if (ok()) {
  process.exit(0)
}

console.log('[ensure-electron] repairing Electron install…')

const installJs = path.join(electronRoot, 'install.js')
if (fs.existsSync(installJs)) {
  spawnSync(process.execPath, [installJs], { stdio: 'inherit', env: process.env })
}

if (!ok() && process.platform === 'darwin') {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  const cacheRoot = path.join(os.homedir(), 'Library', 'Caches', 'electron')
  let zip = null
  if (fs.existsSync(cacheRoot)) {
    for (const hash of fs.readdirSync(cacheRoot)) {
      const candidate = path.join(cacheRoot, hash, `electron-v39.2.3-darwin-${arch}.zip`)
      if (fs.existsSync(candidate)) {
        zip = candidate
        break
      }
    }
  }
  if (zip) {
    fs.rmSync(dist, { recursive: true, force: true })
    fs.mkdirSync(dist, { recursive: true })
    const unzip = spawnSync('unzip', ['-q', zip, '-d', dist], { stdio: 'inherit' })
    if (unzip.status === 0) {
      fs.writeFileSync(pathTxt, platformPath)
      fs.writeFileSync(path.join(dist, 'version'), '39.2.3')
    }
  }
}

if (!ok()) {
  if (process.env.npm_lifecycle_event === 'postinstall') {
    console.warn(
      '[ensure-electron] Electron binary missing. Desktop: npm rebuild electron',
    )
    process.exit(0)
  }
  console.error('[ensure-electron] Electron binary still missing. Run: npm rebuild electron')
  process.exit(1)
}

console.log('[ensure-electron] Electron ready at', binary)
