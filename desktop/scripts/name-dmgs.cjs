'use strict'

/**
 * electron-builder names the files arm64 and x64. Rename them so a person
 * can tell which Mac they have.
 */

const fs = require('node:fs')
const path = require('node:path')

const dir = path.join(__dirname, '..', '..', 'desktop-dist')
if (!fs.existsSync(dir)) process.exit(0)

for (const name of fs.readdirSync(dir)) {
  if (!name.endsWith('.dmg')) continue
  const next = name.includes('arm64')
    ? name.replace('arm64', 'apple-silicon')
    : name.includes('x64')
      ? name.replace('x64', 'intel')
      : name
  if (next === name) continue
  fs.renameSync(path.join(dir, name), path.join(dir, next))
  console.log(next)
}
