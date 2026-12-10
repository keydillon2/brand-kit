import assert from 'node:assert/strict'
import { test } from 'node:test'
import JSZip from 'jszip'
import { cleanupExtractedText, formatSectionMarkdown } from '../lib/brand-kit/cleanup'
import { extractPdfText } from '../lib/brand-kit/extract'
import { friendlyFailure, BrandKitError } from '../lib/brand-kit/errors'
import { resolveLlmConfig } from '../lib/brand-kit/llm'
import { structureBrandKit } from '../lib/brand-kit/structure'
import { applyModelThoughts, composeAgentKit, thoughtIsFaithful } from '../lib/brand-kit/thoughts'
import type { BrandKitResult } from '../lib/brand-kit/types'
import { brandKitDownloadName, packageBrandKitZip } from '../lib/brand-kit/zip'
import { compareVersions } from '../desktop/version.cjs'

const DECK = [
  'BRAND VOICE',
  'We speak plainly and we do not dress it up with extra claims or slogans.',
  '',
  '-- 2 of 4 --',
  '12',
  '',
  'What we heard',
  'Customers asked for a calmer tone in every public note and product screen.',
].join('\n')

test('cleanup joins soft wraps and drops page markers', () => {
  const wrapped = cleanupExtractedText('We speak in\nplain words.\n-- 1 of 2 --\n12\n')
  assert.equal(wrapped.text, 'We speak in plain words.')
  assert.ok(wrapped.stats.softWrapsJoined >= 1)
  assert.ok(wrapped.stats.pageMarkersRemoved >= 2)

  const hyphen = cleanupExtractedText('brand-\nkit')
  assert.equal(hyphen.text, 'brandkit')

  const headings = cleanupExtractedText('BRAND VOICE\nPlain words start here and stay on their own line.')
  assert.match(headings.text, /BRAND VOICE\nPlain words start here/)
})

test('section formatting promotes a caps label and keeps the source words', () => {
  const body = formatSectionMarkdown('Voice', 'BRAND VOICE\nWe speak plainly.', true)
  assert.match(body, /^# Voice/)
  assert.match(body, /## BRAND VOICE/)
  assert.match(body, /We speak plainly/)
  assert.doesNotMatch(body, /invented/)
})

test('structure keeps deck order, sentences, and drops page chrome', () => {
  const kit = structureBrandKit({
    text: DECK,
    sourceName: 'Acme Strategy.pdf',
    pageCount: 4,
    documentTitle: 'Acme',
  })

  const names = kit.sections.map((section) => section.filename)
  assert.deepEqual(names, [
    'README.md',
    'brand-kit.md',
    'summary.md',
    'project-instructions.md',
    'AGENTS.md',
    '99-source-extract.md',
  ])

  const document = kit.sections.find((section) => section.id === 'brand-kit')?.body || ''
  const source = kit.sections.find((section) => section.id === 'source')?.body || ''
  const sentence = 'We speak plainly and we do not dress it up with extra claims or slogans.'

  assert.match(document, /# Acme/)
  assert.match(document, /## Voice and tone/)
  assert.match(document, new RegExp(sentence.replace(/[.]/g, '\\.')))
  assert.match(document, /What we heard/)
  assert.match(document, /## Pages we could not read/)
  assert.match(source, new RegExp(sentence.replace(/[.]/g, '\\.')))
  assert.doesNotMatch(source, /-- 2 of 4 --/)
})

test('zip contains the cleaned markdown files', async () => {
  const kit = structureBrandKit({
    text: DECK,
    sourceName: 'Acme Strategy.pdf',
    pageCount: 4,
  })
  const bytes = await packageBrandKitZip(kit)
  const zip = await JSZip.loadAsync(bytes)
  const paths = Object.keys(zip.files).filter((name) => !name.endsWith('/'))
  assert.ok(paths.some((name) => name.endsWith('brand-kit.md')))
  assert.ok(paths.some((name) => name.endsWith('summary.md')))
  assert.ok(paths.some((name) => name.endsWith('project-instructions.md')))
  assert.ok(paths.some((name) => name.endsWith('AGENTS.md')))
  assert.ok(paths.some((name) => name.endsWith('README.md')))
  assert.ok(paths.some((name) => name.endsWith('99-source-extract.md')))
  assert.equal(brandKitDownloadName('Acme Strategy.pdf'), 'acme-strategy-brand-kit.zip')

  const documentPath = paths.find((name) => name.endsWith('brand-kit.md'))
  assert.ok(documentPath)
  const document = await zip.file(documentPath)?.async('string')
  assert.match(document || '', /We speak plainly/)
})

test('thoughts stay inside the source wording', () => {
  const source = 'We speak plainly'
  assert.equal(thoughtIsFaithful('We speak plainly.', source), true)
  assert.equal(thoughtIsFaithful('We speak plainly to customers.', source), false)

  const applied = applyModelThoughts([{ heading: 'Voice', lines: ['We speak plainly'] }], JSON.stringify({
    blocks: [
      { thought: 'We speak plainly.', incomplete: false },
      { thought: 'We speak plainly to customers.', incomplete: false },
    ],
  }))
  assert.equal(applied[0]?.thought, 'We speak plainly.')
  assert.equal(applied[0]?.incomplete, false)
})

test('a missing key is a clear error, not a silent extract', async () => {
  const keys = ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'AI_GATEWAY_API_KEY', 'BRAND_KIT_LLM_MODEL'] as const
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  for (const key of keys) delete process.env[key]
  const kit: BrandKitResult & { blocks: { heading: string; lines: string[] }[] } = {
    sourceName: 'acme.pdf',
    pageCount: 1,
    generatedAt: '2026-01-01T00:00:00.000Z',
    sections: [],
    blocks: [{ heading: 'Voice', lines: ['We speak plainly'] }],
  }
  try {
    await assert.rejects(
      () => composeAgentKit(kit),
      (error: unknown) => {
        assert.ok(error instanceof BrandKitError)
        assert.equal(error.status, 401)
        assert.match(error.message, /Add your AI key/)
        return true
      },
    )
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  }
})

test('key selection reads only the environment it is given', () => {
  assert.equal(resolveLlmConfig({}), null)
  const openai = resolveLlmConfig({ OPENAI_API_KEY: 'sk-test-value' })
  assert.equal(openai?.provider, 'openai')
  assert.equal(openai && 'model' in openai ? openai.model : '', 'gpt-4o-mini')
  const anthropic = resolveLlmConfig({ ANTHROPIC_API_KEY: 'sk-ant-test' })
  assert.equal(anthropic?.provider, 'anthropic')
  assert.match(anthropic && 'model' in anthropic ? anthropic.model : '', /claude/)
})

test('a file that is not a PDF gets a plain error', async () => {
  await assert.rejects(
    () => extractPdfText(new TextEncoder().encode('%PDF-1.1 not a real pdf')),
    (error: unknown) => {
      const friendly = friendlyFailure(error)
      assert.match(friendly.message, /could not read that PDF/i)
      assert.equal(friendly.status, 422)
      return true
    },
  )
})

test('pdf and key failures stay in plain language', () => {
  assert.match(friendlyFailure(new Error('No password given')).message, /password/)
  assert.match(
    friendlyFailure(new Error('Brand Kit could not find any text in this PDF.')).message,
    /text/,
  )
  assert.match(friendlyFailure(new Error('Invalid PDF structure')).message, /could not read that PDF/i)
  assert.equal(friendlyFailure(new BrandKitError('Add your AI key in Settings.', 401)).status, 401)
  assert.match(friendlyFailure(new Error('pdfjs worker missing at /Users/someone')).message, /Reinstall/)
})

test('update versions compare as people expect', () => {
  assert.equal(compareVersions('0.1.0', '0.1.0'), 0)
  assert.equal(compareVersions('v0.2.0', '0.1.9'), 1)
  assert.equal(compareVersions('0.1.0', '0.1.1'), -1)
  assert.equal(compareVersions('nope', '0.1.0'), 0)
})
