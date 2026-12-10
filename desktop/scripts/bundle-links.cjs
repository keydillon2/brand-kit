'use strict'

/**
 * A shipped Mac app must not contain symlinks that point at the machine
 * that built it. Next's standalone output links pdf-parse and pdfjs-dist
 * with paths that only exist on the build runner.
 */

const fs = require('node:fs')
const path = require('node:path')

/**
 * Next traces pdf-parse and pdfjs-dist as hashed symlinks under
 * `.next/node_modules`. Point those at the complete packages inside this
 * tree, then copy the files so nothing still points at the build machine.
 */
function embedTracedPackages(nextRoot) {
  const traced = path.join(nextRoot, '.next', 'node_modules')
  if (!fs.existsSync(traced)) return
  for (const name of fs.readdirSync(traced)) {
    const full = path.join(traced, name)
    const pkg = tracedPackageName(name)
    const bundled = pkg ? path.join(nextRoot, 'node_modules', pkg) : null
    const bundledOk = bundled && fs.existsSync(path.join(bundled, 'package.json'))
    const isLink = fs.lstatSync(full).isSymbolicLink()
    const incomplete =
      pkg === 'pdf-parse' &&
      !fs.existsSync(path.join(full, 'dist', 'pdf-parse', 'cjs', 'index.cjs'))
    if (!isLink && !incomplete) continue
    const source = bundledOk ? bundled : fs.realpathSync(full)
    fs.rmSync(full, { recursive: true, force: true })
    fs.cpSync(source, full, { recursive: true, dereference: true })
  }
  materializeSymlinks(nextRoot)
}

function tracedPackageName(hashedName) {
  if (hashedName.startsWith('pdfjs-dist-')) return 'pdfjs-dist'
  if (hashedName.startsWith('pdf-parse-')) return 'pdf-parse'
  return null
}

function materializeSymlinks(root) {
  walk(root)

  function walk(dir) {
    let names
    try {
      names = fs.readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const full = path.join(dir, name)
      let stat
      try {
        stat = fs.lstatSync(full)
      } catch {
        continue
      }
      if (stat.isSymbolicLink()) {
        const link = fs.readlinkSync(full)
        let target
        try {
          target = fs.realpathSync(full)
        } catch {
          throw new Error(`Dangling symlink in the app bundle: ${full} -> ${link}`)
        }
        const targetStat = fs.statSync(target)
        fs.rmSync(full, { recursive: true, force: true })
        fs.cpSync(target, full, { recursive: true, dereference: true })
        if (targetStat.isDirectory()) walk(full)
        continue
      }
      if (stat.isDirectory()) walk(full)
    }
  }
}

/**
 * Symlinks that are absolute, dangling, or resolve outside the bundle.
 * Relative links that stay inside the .app are allowed (Electron uses those).
 */
function findOutsideSymlinks(bundleRoot) {
  const root = fs.realpathSync(bundleRoot)
  const problems = []

  walk(bundleRoot)
  return problems

  function walk(dir) {
    let names
    try {
      names = fs.readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const full = path.join(dir, name)
      let stat
      try {
        stat = fs.lstatSync(full)
      } catch {
        continue
      }
      if (stat.isSymbolicLink()) {
        const link = fs.readlinkSync(full)
        let resolved
        try {
          resolved = fs.realpathSync(full)
        } catch {
          problems.push(`${path.relative(root, full)} -> ${link} (dangling)`)
          continue
        }
        const inside = resolved === root || resolved.startsWith(root + path.sep)
        if (path.isAbsolute(link) || !inside) {
          problems.push(`${path.relative(root, full)} -> ${link}`)
        }
        continue
      }
      if (stat.isDirectory()) walk(full)
    }
  }
}

module.exports = {
  embedTracedPackages,
  materializeSymlinks,
  findOutsideSymlinks,
}
