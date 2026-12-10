/**
 * Turn cleaned PDF text into one Markdown document.
 * Rules are layout signals from the extract: running headers, page numbers,
 * letter-spaced slide marks, name/role stacks, and broken lines. Wording stays
 * the source wording.
 */

const LIST_START = /^(?:[-*+•●▪◦–—]|\d+[.)])\s+/
const PAGE_NUM = /^(?:\d{1,4})(?:\s+\d{1,4}){0,4}$/
const SENTENCE_END = /[.!?…]["'”’)]?$/
const SMALL_WORD = /^(and|or|of|the|for|to|in|on|at|by|a|an|&)$/i

export type SourceBlock = {
  heading: string | null
  lines: string[]
}

export type DocumentOutline = {
  markdown: string
  headings: string[]
  blocks: SourceBlock[]
}

export function buildDocumentMarkdown(text: string): DocumentOutline {
  const lines = text
    .split('\n')
    .map(normalizeLine)
    .filter((line) => line && !PAGE_NUM.test(line))

  const counts = new Map<string, number>()
  for (const line of lines) {
    if (line.length > 48) continue
    const key = line.toLowerCase()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const chrome = new Set(
    [...counts.entries()].filter(([, count]) => count >= 3).map(([key]) => key),
  )

  type Item = { kind: 'heading' | 'text'; text: string }
  const items: Item[] = []
  const seenChromeHeadings = new Set<string>()

  for (let i = 0; i < lines.length; i++) {
    const line = stripLeadingChrome(lines[i], chrome)
    if (!line) continue
    const key = line.toLowerCase()
    const next = nextContent(lines, i + 1, chrome)

    if (chrome.has(key)) {
      if (!seenChromeHeadings.has(key)) {
        seenChromeHeadings.add(key)
        items.push({ kind: 'heading', text: line })
      }
      continue
    }

    if (isHeading(line, next)) {
      items.push({ kind: 'heading', text: line.replace(/:$/, '') })
      continue
    }

    items.push({ kind: 'text', text: line })
  }

  const joined = joinBrokenLines(items)
  const rendered = render(joined)
  return { ...rendered, blocks: toBlocks(joined) }
}

function normalizeLine(raw: string): string {
  const collapsed = raw
    .replace(/^#{1,6}\s+/, '')
    .replace(/\t+/g, ' ')
    .replace(/[ ]{2,}/g, ' ')
    .trim()
  if (!collapsed) return ''
  return collapsed.replace(/(?:[A-Z] ){2,}[A-Z]/g, (mark) => mark.replace(/ /g, ''))
}

function stripLeadingChrome(line: string, chrome: Set<string>): string {
  const parts = line.split(/\s+/)
  // Only peel an ALL-CAPS running header off the front of a line ("LEXUS own a car").
  // A sentence that starts with the brand name stays intact.
  if (
    parts.length > 1 &&
    chrome.has(parts[0].toLowerCase()) &&
    parts[0] === parts[0].toUpperCase() &&
    /[A-Z]/.test(parts[0])
  ) {
    return parts.slice(1).join(' ')
  }
  return line
}

function nextContent(lines: string[], start: number, chrome: Set<string>): string | undefined {
  for (let i = start; i < lines.length; i++) {
    const line = stripLeadingChrome(lines[i], chrome)
    if (!line) continue
    if (chrome.has(line.toLowerCase())) continue
    if (PAGE_NUM.test(line)) continue
    return line
  }
  return undefined
}

function isHeading(line: string, next: string | undefined): boolean {
  if (LIST_START.test(line)) return false
  const words = line.split(/\s+/)
  if (words.length > 12 || line.length > 80) return false
  if (isMostlyCaps(line) && (words.length >= 2 || line.length >= 8)) return true
  if (isNameLike(line) && next && (isNameLike(next) || isRoleLike(next))) return false
  if (
    !isMostlyCaps(line) &&
    isTitleCase(line) &&
    next &&
    !isMostlyCaps(next) &&
    isTitleCase(next) &&
    next.split(/\s+/).length <= 6
  ) {
    return false
  }
  if (/:$/.test(line) && words.length <= 8) return true
  if (
    isTitleCase(line) &&
    words.length <= 8 &&
    next &&
    next.length >= 40 &&
    !isTitleCase(next)
  ) {
    return true
  }
  return false
}

function isMostlyCaps(line: string): boolean {
  const letters = line.replace(/[^A-Za-z]/g, '')
  if (letters.length < 3) return false
  const caps = (letters.match(/[A-Z]/g) || []).length
  return caps / letters.length >= 0.8 && !/[.!?]$/.test(line)
}

function isTitleCase(line: string): boolean {
  const words = line.replace(/:$/, '').split(/\s+/)
  if (words.length === 0 || words.length > 8) return false
  return words.every((word) => /^[A-Z0-9]/.test(word) || SMALL_WORD.test(word))
}

function isNameLike(line: string): boolean {
  const words = line.split(/\s+/)
  return words.length >= 2 && words.length <= 4 && words.every((word) => /^[A-Z][a-zA-Z’'.-]+$/.test(word))
}

function isRoleLike(line: string): boolean {
  return (
    line.split(/\s+/).length <= 6 &&
    /\b(director|partner|strategist|producer|photographer|designer|manager|editor|host|president|journalist|futurist|creative|account|client|senior|group)\b/i.test(
      line,
    )
  )
}

function joinBrokenLines(items: { kind: 'heading' | 'text'; text: string }[]): {
  kind: 'heading' | 'text'
  text: string
}[] {
  const joined: { kind: 'heading' | 'text'; text: string }[] = []
  for (const item of items) {
    const prev = joined[joined.length - 1]
    if (
      item.kind === 'text' &&
      prev?.kind === 'text' &&
      !SENTENCE_END.test(prev.text) &&
      !LIST_START.test(prev.text) &&
      !LIST_START.test(item.text) &&
      /^[a-z(“"']/.test(item.text)
    ) {
      prev.text = `${prev.text} ${item.text}`
      continue
    }
    joined.push({ ...item })
  }
  return joined
}

function toBlocks(items: { kind: 'heading' | 'text'; text: string }[]): SourceBlock[] {
  const blocks: SourceBlock[] = []
  let current: SourceBlock | null = null
  const push = () => {
    if (current && (current.heading || current.lines.length > 0)) blocks.push(current)
  }
  for (const item of items) {
    if (item.kind === 'heading') {
      push()
      current = { heading: item.text, lines: [] }
      continue
    }
    if (!current) current = { heading: null, lines: [] }
    const line = LIST_START.test(item.text)
      ? item.text.replace(/^[+•●▪◦–—]\s+/, '- ').replace(/^(\d+)[.)]\s+/, '$1. ')
      : item.text
    current.lines.push(line)
  }
  push()
  return blocks
}

function render(items: { kind: 'heading' | 'text'; text: string }[]): {
  markdown: string
  headings: string[]
} {
  const out: string[] = []
  const headings: string[] = []
  for (const item of items) {
    if (item.kind === 'heading') {
      headings.push(item.text)
      if (out.length && out[out.length - 1] !== '') out.push('')
      out.push(`## ${item.text}`)
      out.push('')
      continue
    }
    if (LIST_START.test(item.text)) {
      out.push(item.text.replace(/^[+•●▪◦–—]\s+/, '- ').replace(/^(\d+)[.)]\s+/, '$1. '))
      continue
    }
    out.push(item.text)
    out.push('')
  }
  return {
    markdown: out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n',
    headings,
  }
}
