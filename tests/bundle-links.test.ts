import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { findOutsideSymlinks, materializeSymlinks } from '../desktop/scripts/bundle-links.cjs'

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brand-kit-links-'))
}

test('absolute symlinks are copied into the bundle', () => {
  const root = tempDir()
  const outside = tempDir()
  fs.writeFileSync(path.join(outside, 'plain.txt'), 'hello from outside')
  const linked = path.join(root, 'nested')
  fs.mkdirSync(linked, { recursive: true })
  fs.symlinkSync(path.join(outside, 'plain.txt'), path.join(linked, 'plain.txt'))

  assert.equal(findOutsideSymlinks(root).length, 1)
  materializeSymlinks(root)
  assert.deepEqual(findOutsideSymlinks(root), [])
  assert.equal(fs.readFileSync(path.join(linked, 'plain.txt'), 'utf8'), 'hello from outside')
  assert.equal(fs.lstatSync(path.join(linked, 'plain.txt')).isSymbolicLink(), false)
  fs.rmSync(root, { recursive: true, force: true })
  fs.rmSync(outside, { recursive: true, force: true })
})

test('a relative link that stays inside the bundle is allowed', () => {
  const root = tempDir()
  fs.writeFileSync(path.join(root, 'real.txt'), 'inside')
  fs.symlinkSync('real.txt', path.join(root, 'alias.txt'))
  assert.deepEqual(findOutsideSymlinks(root), [])
  fs.rmSync(root, { recursive: true, force: true })
})

test('a dangling symlink is reported', () => {
  const root = tempDir()
  fs.symlinkSync('missing.txt', path.join(root, 'gone.txt'))
  const problems = findOutsideSymlinks(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /dangling/)
  fs.rmSync(root, { recursive: true, force: true })
})
