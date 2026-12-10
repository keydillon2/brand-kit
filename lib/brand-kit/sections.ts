/**
 * Every kit uses the same section order.
 * Text that does not fit a section is kept under Other notes.
 * Pages that could not be read are listed, not skipped.
 */

export type PageStatus = 'text' | 'picture' | 'unread'

export type PageRead = {
  page: number
  markdown: string
  status: PageStatus
  note?: string
}

export const SECTION_KEYS = [
  'overview',
  'positioning',
  'audience',
  'voice',
  'messaging',
  'dos',
  'colors',
  'typography',
  'logo',
  'other',
] as const

export type SectionKey = (typeof SECTION_KEYS)[number]

export type SectionBodies = Record<SectionKey, string>

const NOT_FOUND = 'Not found in this PDF.'

const BUCKETS: { key: SectionKey; test: RegExp }[] = [
  { key: 'logo', test: /\blogos?\b|wordmark|clear space|lockup/i },
  { key: 'colors', test: /\bcolou?rs?\b|\bpalette\b|\bhex\b|\bswatch\b|#[0-9a-f]{3,8}\b/i },
  { key: 'typography', test: /\btypograph|\btypeface\b|\bfonts?\b|\btype specs?\b/i },
  { key: 'dos', test: /\bdo'?s\b|\bdon'?ts?\b|\bdo not\b|\bnever\b/i },
  { key: 'messaging', test: /\bmessaging\b|\bclaims?\b|\btagline\b|\bslogan\b|approved line|boilerplate/i },
  { key: 'voice', test: /\bvoice\b|\btone\b|\bpersonality\b|\bwe speak\b|\bwe sound\b/i },
  { key: 'audience', test: /\baudience\b|\bcustomers?\b|who we (serve|heard)|\btarget\b/i },
  { key: 'positioning', test: /\bpositioning\b|\bpurpose\b|\bmission\b|\bvision\b|\bpromise\b/i },
  { key: 'overview', test: /\boverview\b|\babout\b|\bintroduction\b|who we are|brand story/i },
]

const HEX = /#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})\b/g

export function emptySections(): SectionBodies {
  return {
    overview: '',
    positioning: '',
    audience: '',
    voice: '',
    messaging: '',
    dos: '',
    colors: '',
    typography: '',
    logo: '',
    other: '',
  }
}

export function pageNeedsPictureRead(markdown: string): boolean {
  const text = markdown
    .replace(/^#+\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const words = text.match(/[A-Za-z]{3,}/g) ?? []
  const hex = text.match(/#[0-9A-Fa-f]{3,8}\b/g) ?? []
  const letters = text.replace(/[^A-Za-z0-9]/g, '')
  return words.length + hex.length < 2 && letters.length < 12
}

export function sectionsFromPages(pages: PageRead[]): SectionBodies {
  const sections = emptySections()
  const colorLines: string[] = []

  for (const page of pages) {
    if (page.status === 'unread') continue
    const blocks = blocksFromMarkdown(page.markdown)
    for (const block of blocks) {
      const key = bucketFor(block.heading, block.body)
      const piece = block.heading ? `### ${block.heading}\n\n${block.body}`.trim() : block.body.trim()
      if (!piece) continue
      sections[key] = join(sections[key], piece)
      for (const line of piece.split('\n')) {
        if (HEX.test(line)) colorLines.push(line.trim())
        HEX.lastIndex = 0
      }
    }
  }

  if (colorLines.length && !sections.colors.includes(colorLines[0])) {
    sections.colors = join(sections.colors, colorLines.join('\n'))
  }
  return sections
}

export function renderBrandKit(name: string, sections: SectionBodies, unread: string[]): string {
  const visual = [
    '## Visual identity',
    '',
    '### Colors',
    '',
    bodyOrMissing(sections.colors),
    '',
    '### Typography',
    '',
    bodyOrMissing(sections.typography),
    '',
    '### Logo usage',
    '',
    bodyOrMissing(sections.logo),
  ].join('\n')

  const parts = [
    `# ${name}`,
    '',
    'The sections are always in this order. If something was not in the PDF, the section says so.',
    '',
    '## Overview',
    '',
    bodyOrMissing(sections.overview),
    '',
    '## Positioning',
    '',
    bodyOrMissing(sections.positioning),
    '',
    '## Audience',
    '',
    bodyOrMissing(sections.audience),
    '',
    '## Voice and tone',
    '',
    bodyOrMissing(sections.voice),
    '',
    '## Messaging and approved claims',
    '',
    bodyOrMissing(sections.messaging),
    '',
    "## Do's and don'ts",
    '',
    bodyOrMissing(sections.dos),
    '',
    visual,
    '',
    '## Other notes from the PDF',
    '',
    bodyOrMissing(sections.other, 'Nothing else was left over.'),
    '',
    '## Pages we could not read',
    '',
    unread.length
      ? unread.map((line) => `- ${line}`).join('\n')
      : 'Every page was read. Picture pages, if any, were read with your AI key. Check those against the PDF.',
    '',
  ]
  return parts.join('\n').replace(/\n{3,}/g, '\n\n')
}

export function unreadLines(pages: PageRead[]): string[] {
  return pages
    .filter((page) => page.status === 'unread')
    .map((page) => page.note || `Page ${page.page} could not be read.`)
}

/** Drop hex codes the model invented. Keep local text the model left out. */
export function mergeModelSections(
  local: SectionBodies,
  model: Partial<SectionBodies>,
  source: string,
): SectionBodies {
  const merged = emptySections()
  for (const key of SECTION_KEYS) {
    const proposed = typeof model[key] === 'string' ? stripInventedHex(model[key], source).trim() : ''
    const localBody = local[key].trim()
    if (!proposed || proposed === NOT_FOUND) {
      merged[key] = localBody
      continue
    }
    if (localBody && localBody !== NOT_FOUND && !covers(proposed, localBody)) {
      merged[key] = `${proposed}\n\n${localBody}`.trim()
    } else {
      merged[key] = proposed
    }
  }
  const rendered = renderBrandKit('Brand', merged, [])
  const leftovers = missingLines(local, rendered)
  if (leftovers.length) {
    merged.other = join(merged.other, leftovers.join('\n\n'))
  }
  return merged
}

export function parseSectionJson(raw: string): Partial<SectionBodies> | null {
  try {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start === -1 || end === -1) return null
    const data = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
    const sections: Partial<SectionBodies> = {}
    for (const key of SECTION_KEYS) {
      const value = data[key]
      if (typeof value === 'string') sections[key] = value.trim()
    }
    return sections
  } catch {
    return null
  }
}

export function stripInventedHex(text: string, source: string): string {
  const known = new Set((source.match(HEX) ?? []).map((hex) => hex.toLowerCase()))
  HEX.lastIndex = 0
  return text
    .split('\n')
    .map((line) => {
      const codes = line.match(HEX) ?? []
      HEX.lastIndex = 0
      if (codes.length === 0) return line
      const invented = codes.filter((code) => !known.has(code.toLowerCase()))
      if (invented.length === 0) return line
      let next = line
      for (const code of invented) next = next.replace(code, '').replace(/\(\s*\)/g, '')
      next = next.replace(/[ ]{2,}/g, ' ').trim()
      if (!next.replace(/[|#:\-]/g, '').trim()) return ''
      return `${next} (a hex code was removed because it was not in the PDF)`
    })
    .filter((line) => line.trim().length > 0)
    .join('\n')
}

export function summaryFromKit(markdown: string, limit = 12000): string {
  const sections = markdown.split(/(?=^## )/m).map((part) => part.trim()).filter(Boolean)
  const title = sections[0]?.startsWith('# ') ? sections[0].split('\n')[0] : '# Brand summary'
  const bodies = sections.filter((part) => part.startsWith('## '))
  const chunks = bodies.map((part) => {
    if (part.length <= 900) return part
    return `${part.slice(0, 900).trim()}\n\n… The rest of this section is in brand-kit.md.`
  })
  let summary = [title, '', 'A short copy of the kit for an AI tool. The full writing is in brand-kit.md.', '', chunks.join('\n\n')].join('\n')
  if (summary.length > limit) {
    summary = `${summary.slice(0, limit).trim()}\n\n… Cut here so this file stays short. Open brand-kit.md for the rest.`
  }
  return `${summary.trim()}\n`
}

export function projectInstructions(markdown: string): string {
  return [
    '# Project instructions',
    '',
    'You are helping with this brand. Follow the kit below.',
    '',
    '- Use only claims, colors, and type that are written here.',
    '- If a section says it was not found, do not guess.',
    '- If a page could not be read, do not invent what was on it.',
    '- Quote the kit when the words must stay exact.',
    '',
    markdown.trim(),
    '',
  ].join('\n')
}

export function agentsFile(markdown: string): string {
  return [
    '# AGENTS.md',
    '',
    'Follow this brand kit when writing copy, UI, or code for this brand.',
    '',
    '## Rules',
    '',
    '- Do not invent a claim, audience, hex code, or font.',
    '- Prefer the words in Voice and tone, and Messaging and approved claims.',
    '- Treat Do\'s and don\'ts as hard rules.',
    '- Pages listed under "Pages we could not read" are missing. Say so instead of filling them in.',
    '',
    markdown.trim(),
    '',
  ].join('\n')
}

export function readmeForKit(name: string, sourceName: string): string {
  return [
    `# ${name}`,
    '',
    `Made from \`${sourceName}\` on ${new Date().toISOString().slice(0, 10)}.`,
    '',
    '## What is in this folder',
    '',
    '- [brand-kit.md](./brand-kit.md) is the full kit. The sections are in the same order every time.',
    '- [summary.md](./summary.md) is a shorter copy for an AI tool.',
    '- [project-instructions.md](./project-instructions.md) is ready to paste into a Claude or ChatGPT project.',
    '- [AGENTS.md](./AGENTS.md) is a rules file for Cursor and other coding agents.',
    '- [99-source-extract.md](./99-source-extract.md) is the text taken from the PDF, including pages that could not be read.',
    '',
    'If a section says it was not found, it was not in the PDF.',
    '',
  ].join('\n')
}

export function sourceExtract(sourceName: string, pageCount: number, pages: PageRead[]): string {
  const pagesLabel = `${pageCount} page${pageCount === 1 ? '' : 's'}`
  const body = pages
    .map((page) => {
      const heading = `## Page ${page.page}`
      if (page.status === 'unread') {
        return `${heading}\n\n${page.note || 'This page could not be read.'}`
      }
      const note =
        page.status === 'picture'
          ? 'Read from a picture on this page with your AI key. Check it against the PDF.\n\n'
          : ''
      return `${heading}\n\n${note}${page.markdown.trim() || '_No text on this page._'}`
    })
    .join('\n\n')
  return [
    '# Source extract',
    '',
    `Taken from \`${sourceName}\` (${pagesLabel}).`,
    'Columns are read one at a time. Wide gaps are turned into tables. Nothing is thrown away on purpose.',
    '',
    body,
    '',
  ].join('\n')
}

function blocksFromMarkdown(markdown: string): { heading: string | null; body: string }[] {
  const lines = markdown.split('\n')
  const blocks: { heading: string | null; body: string }[] = []
  let heading: string | null = null
  let body: string[] = []
  const flush = () => {
    const text = body.join('\n').trim()
    if (heading || text) blocks.push({ heading, body: text })
    body = []
  }
  for (const line of lines) {
    const marked = /^(?:#{1,3}\s+)(.+)$/.exec(line.trim())
    const plain = !marked && isPlainHeading(line, body.length === 0)
    if (marked || plain) {
      flush()
      heading = (marked?.[1] || line).trim().replace(/:$/, '')
      continue
    }
    body.push(line)
  }
  flush()
  return blocks
}

function isPlainHeading(line: string, atStart: boolean): boolean {
  const trimmed = line.trim()
  if (!trimmed || trimmed.length > 60 || trimmed.startsWith('|') || trimmed.startsWith('- ')) return false
  if (/[.!?]$/.test(trimmed)) return false
  const letters = trimmed.replace(/[^A-Za-z]/g, '')
  if (letters.length >= 3 && letters === letters.toUpperCase()) return true
  return atStart && trimmed.split(/\s+/).length <= 6 && /^[A-Z]/.test(trimmed) && !trimmed.includes('|')
}

function bucketFor(heading: string | null, body: string): SectionKey {
  const sample = `${heading ?? ''}\n${body.slice(0, 280)}`
  for (const bucket of BUCKETS) {
    if (bucket.test.test(sample)) return bucket.key
  }
  return 'other'
}

function bodyOrMissing(body: string, empty = NOT_FOUND): string {
  const trimmed = body.trim()
  return trimmed || empty
}

function join(left: string, right: string): string {
  if (!left.trim()) return right.trim()
  if (!right.trim()) return left.trim()
  return `${left.trim()}\n\n${right.trim()}`
}

function covers(proposed: string, local: string): boolean {
  const words = distinctive(local)
  if (words.length === 0) return true
  const folded = proposed.toLowerCase()
  const hits = words.filter((word) => folded.includes(word)).length
  return hits / words.length >= 0.6
}

function missingLines(local: SectionBodies, rendered: string): string[] {
  const leftovers: string[] = []
  for (const key of SECTION_KEYS) {
    for (const line of local[key].split('\n')) {
      const trimmed = line.trim()
      if (trimmed.length < 28 || trimmed.startsWith('#') || trimmed.startsWith('|---')) continue
      if (!covers(rendered, trimmed)) leftovers.push(trimmed)
    }
  }
  return leftovers
}

function distinctive(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]{5,}/g) ?? []
}
