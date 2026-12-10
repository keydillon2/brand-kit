'use strict'

/**
 * After the Mac apps are packed, refuse a bundle that still points outside
 * itself, then read a tiny PDF with the copy of pdf-parse shipped inside it.
 */

const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { findOutsideSymlinks } = require('./bundle-links.cjs')

const root = path.join(__dirname, '..', '..')
const dist = path.join(root, 'desktop-dist')
const fixture = path.join(__dirname, '..', 'fixtures', 'plain.pdf')

function findApps(dir) {
  if (!fs.existsSync(dir)) return []
  const found = []
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    if (name.endsWith('.app')) found.push(full)
    else if (fs.statSync(full).isDirectory()) found.push(...findApps(full))
  }
  return found
}

async function readWithPackagedParser(nextRoot) {
  const parserPath = path.join(nextRoot, 'node_modules', 'pdf-parse')
  const workerPath = path.join(
    nextRoot,
    'node_modules',
    'pdfjs-dist',
    'legacy',
    'build',
    'pdf.worker.mjs',
  )
  if (!fs.existsSync(path.join(parserPath, 'package.json'))) {
    throw new Error(`Packaged pdf-parse is missing at ${parserPath}`)
  }
  if (!fs.existsSync(workerPath) || fs.lstatSync(workerPath).isSymbolicLink()) {
    throw new Error(`Packaged pdfjs worker is missing at ${workerPath}`)
  }

  const tracedDir = path.join(nextRoot, '.next', 'node_modules')
  if (fs.existsSync(tracedDir)) {
    for (const name of fs.readdirSync(tracedDir)) {
      const full = path.join(tracedDir, name)
      if (fs.lstatSync(full).isSymbolicLink()) {
        throw new Error(`Traced package is still a symlink: ${full} -> ${fs.readlinkSync(full)}`)
      }
      const entry = path.join(full, 'package.json')
      if (!fs.existsSync(entry)) {
        throw new Error(`Traced package has no files: ${full}`)
      }
      if (name.startsWith('pdf-parse')) {
        const traced = require(full)
        if (typeof (traced.PDFParse || traced) !== 'function') {
          throw new Error(`Traced pdf-parse did not load from ${full}`)
        }
      }
    }
  }

  const loaded = require(parserPath)
  const { PDFParse } = loaded
  PDFParse.setWorker(pathToFileURL(workerPath).href)
  const parser = new PDFParse({ data: new Uint8Array(fs.readFileSync(fixture)) })
  try {
    const text = await parser.getText()
    const value = (text.text || '').replace(/\s+/g, ' ').trim()
    if (!value.includes('We speak plainly')) {
      throw new Error(`Packaged PDF parser returned unexpected text: ${JSON.stringify(value)}`)
    }
    return value
  } finally {
    await parser.destroy().catch(() => undefined)
  }
}

async function main() {
  const apps = findApps(dist).filter((app) => path.basename(app) === 'Brand Kit.app')
  if (apps.length === 0) {
    console.error('No packaged Brand Kit.app under desktop-dist. Run npm run desktop:dist first.')
    process.exit(1)
  }

  for (const app of apps) {
    const problems = findOutsideSymlinks(app)
    if (problems.length) {
      console.error(`Symlinks point outside ${app}:`)
      for (const problem of problems) console.error(`  ${problem}`)
      process.exit(1)
    }
    const nextRoot = path.join(app, 'Contents', 'Resources', 'next')
    const text = await readWithPackagedParser(nextRoot)
    console.log(`OK ${path.relative(dist, app)} read: ${text}`)
  }
}

main().catch((error) => {
  console.error(error?.stack || error)
  process.exit(1)
})
