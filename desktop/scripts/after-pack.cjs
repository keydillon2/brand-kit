'use strict'

/**
 * electron-builder often omits nested node_modules from extraResources.
 * After pack, ensure the Next standalone runtime + pdfjs worker are complete.
 */

const fs = require('node:fs')
const path = require('node:path')
const { embedTracedPackages } = require('./bundle-links.cjs')

function ensureDirCopy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.cpSync(src, dest, { recursive: true, dereference: true })
}

exports.default = async function afterPack(context) {
  const packNext = path.join(context.packager.projectDir, 'desktop-pack', 'next')
  const resourcesNext =
    context.electronPlatformName === 'darwin'
      ? path.join(
          context.appOutDir,
          `${context.packager.appInfo.productFilename}.app`,
          'Contents',
          'Resources',
          'next',
        )
      : path.join(context.appOutDir, 'resources', 'next')

  const needed = path.join(resourcesNext, 'node_modules', 'next')
  if (!fs.existsSync(needed)) {
    const sourceModules = path.join(packNext, 'node_modules')
    if (!fs.existsSync(sourceModules)) {
      throw new Error(
        `[after-pack] Missing ${sourceModules}. Run npm run desktop:prepare first.`,
      )
    }
    console.warn(
      '[after-pack] electron-builder omitted next/node_modules — copying from desktop-pack/next',
    )
    ensureDirCopy(sourceModules, path.join(resourcesNext, 'node_modules'))
  }

  if (!fs.existsSync(needed)) {
    throw new Error(`[after-pack] Still missing ${needed}`)
  }
  console.log('[after-pack] Next runtime OK:', needed)

  const worker = path.join(
    resourcesNext,
    'node_modules',
    'pdfjs-dist',
    'legacy',
    'build',
    'pdf.worker.mjs',
  )
  const sourceBuild = path.join(
    packNext,
    'node_modules',
    'pdfjs-dist',
    'legacy',
    'build',
  )
  if (!fs.existsSync(worker)) {
    if (!fs.existsSync(path.join(sourceBuild, 'pdf.worker.mjs'))) {
      throw new Error(`[after-pack] Missing pdfjs worker at ${sourceBuild}`)
    }
    ensureDirCopy(sourceBuild, path.dirname(worker))
    console.warn('[after-pack] Restored pdfjs legacy/build into packaged app')
  }

  if (!fs.existsSync(worker)) {
    throw new Error(`[after-pack] Still missing pdfjs worker at ${worker}`)
  }
  console.log('[after-pack] pdfjs worker OK:', worker)

  const pdfParseCjs = path.join(
    resourcesNext,
    'node_modules',
    'pdf-parse',
    'dist',
    'pdf-parse',
    'cjs',
    'index.cjs',
  )
  const sourcePdfParse = path.join(packNext, 'node_modules', 'pdf-parse')
  if (!fs.existsSync(pdfParseCjs)) {
    if (!fs.existsSync(path.join(sourcePdfParse, 'package.json'))) {
      throw new Error(`[after-pack] Missing pdf-parse at ${sourcePdfParse}`)
    }
    ensureDirCopy(sourcePdfParse, path.join(resourcesNext, 'node_modules', 'pdf-parse'))
    console.warn('[after-pack] Restored full pdf-parse into packaged app')
  }
  if (!fs.existsSync(pdfParseCjs)) {
    throw new Error(`[after-pack] Still missing pdf-parse CJS at ${pdfParseCjs}`)
  }
  console.log('[after-pack] pdf-parse CJS OK:', pdfParseCjs)

  // Next standalone links pdf-parse and pdfjs with paths from the build machine.
  // Copy those targets into the app so a user's Mac does not need the runner.
  embedTracedPackages(resourcesNext)
  console.log('[after-pack] Embedded PDF libraries inside', resourcesNext)
}
