/**
 * Heuristic cleanup for PDF-extracted text → readable brand-kit Markdown.
 * Runs locally with no network. Soft-wrap reflow + section body formatting.
 */

const PAGE_MARKER = /^(?:--\s*\d+\s+of\s+\d+\s*--|\d{1,3}\.?|\.+)$/
const LIST_START = /^(?:[+\-•●▪◦*]|\d+[.)])\s+/
const ORDERED_LIST = /^\d+[.)]\s+/
const ENDS_SENTENCE = /[.!?…"”']$/
const ENDS_CLAUSE = /[,:;—–-]$/
const HYPHEN_BREAK = /[A-Za-z]-$/

export type CleanupStats = {
  inputLines: number
  outputLines: number
  softWrapsJoined: number
  pageMarkersRemoved: number
}

/** Normalize raw PDF extract before sectioning. */
export function cleanupExtractedText(text: string): {
  text: string
  stats: CleanupStats
} {
  const normalized = normalizeWhitespace(text)
  const { text: reflowed, softWrapsJoined, pageMarkersRemoved } = reflowSoftWraps(normalized)
  const lines = reflowed.split('\n')
  return {
    text: reflowed.trim(),
    stats: {
      inputLines: text.split(/\r?\n/).length,
      outputLines: lines.length,
      softWrapsJoined,
      pageMarkersRemoved,
    },
  }
}

/** Format one section body into cleaner Markdown (headings, lists, paragraphs). */
export function formatSectionMarkdown(title: string, content: string, matched: boolean): string {
  const cleaned = formatBody(content.trim())
  const body = cleaned || '_No matching content found in the source PDF._'
  const note = matched
    ? ''
    : '\n\n> Auto-structured from PDF text. Review and refine before publishing.\n'
  return `# ${title}\n${note}\n${body}\n`
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\f/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function reflowSoftWraps(text: string): {
  text: string
  softWrapsJoined: number
  pageMarkersRemoved: number
} {
  const rawLines = text.split('\n')
  const lines: string[] = []
  let pageMarkersRemoved = 0

  for (const raw of rawLines) {
    const line = raw.replace(/[ \t]+$/g, '')
    const trimmed = line.trim()
    if (!trimmed) {
      if (lines.length === 0 || lines[lines.length - 1] !== '') lines.push('')
      continue
    }
    if (PAGE_MARKER.test(trimmed)) {
      pageMarkersRemoved += 1
      continue
    }
    lines.push(line)
  }

  const out: string[] = []
  let softWrapsJoined = 0
  let i = 0

  while (i < lines.length) {
    let current = lines[i]
    if (current === '') {
      out.push('')
      i += 1
      continue
    }

    while (i + 1 < lines.length) {
      const next = lines[i + 1]
      if (next === '') break
      if (!shouldJoin(current, next)) break
      const joinSpace = HYPHEN_BREAK.test(current.trimEnd()) ? '' : ' '
      const left = HYPHEN_BREAK.test(current.trimEnd())
        ? current.trimEnd().slice(0, -1)
        : current.trimEnd()
      current = `${left}${joinSpace}${next.trimStart()}`
      softWrapsJoined += 1
      i += 1
    }

    out.push(current)
    i += 1
  }

  // Collapse 3+ blanks again after joins
  const collapsed = out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return { text: collapsed, softWrapsJoined, pageMarkersRemoved }
}

function shouldJoin(current: string, next: string): boolean {
  const a = current.trim()
  const b = next.trim()
  if (!a || !b) return false
  if (isStructuralLine(a) || isStructuralLine(b)) return false
  // New list row starts a block; but a list row may soft-wrap onto lowercase prose
  if (LIST_START.test(b)) return false
  if (LIST_START.test(a) && !/^[a-z(‘'"]/.test(b) && !HYPHEN_BREAK.test(a)) return false

  // Soft wrap onto lowercase / paren / opening quote always joins
  if (/^[a-z(‘'"]/.test(b)) return true
  if (HYPHEN_BREAK.test(a)) return true

  // Keep real headings / slogans separate from following capitalized body
  if (isStrictHeading(a) && !/^[a-z]/.test(b)) return false
  if (isShortLabelLine(a) && !/^[a-z]/.test(b) && b.length >= 40) return false

  // Clause continuation onto a capitalized line (rare; require explicit clause end)
  if (ENDS_CLAUSE.test(a) && !ENDS_SENTENCE.test(a) && !isStrictHeading(b)) {
    return true
  }

  return false
}

function isStructuralLine(line: string): boolean {
  // Page chrome only — list rows are handled separately so soft-wraps can join
  return PAGE_MARKER.test(line)
}

const SMALL_WORDS =
  /^(and|or|of|the|for|to|in|on|at|by|with|from|as|a|an|is|are|be|been|being|we|our|your|&|x|vs)$/i

function isAllCapsLabel(line: string): boolean {
  return (
    line === line.toUpperCase() &&
    /[A-Z]/.test(line) &&
    line.length <= 60 &&
    !/[.!?]$/.test(line)
  )
}

/** Slogans / labels that are mostly uppercase (allowing small words like "x"). */
function isMostlyCapsLabel(line: string): boolean {
  if (line.length > 70 || /[.!?]$/.test(line)) return false
  const letters = line.replace(/[^A-Za-z]/g, '')
  if (letters.length < 3) return false
  const caps = (letters.match(/[A-Z]/g) || []).length
  return caps / letters.length >= 0.72
}

function isTitleCasePhrase(line: string): boolean {
  const words = line.split(/\s+/)
  if (words.length === 0 || words.length > 8) return false
  return words.every((w) => /^[A-Z0-9]/.test(w) || SMALL_WORDS.test(w))
}

/** Short slide labels like "Job to be done" / "What we heard". */
function isShortLabelLine(line: string): boolean {
  const t = line.trim().replace(/:$/, '')
  if (!t || t.length > 48 || t.split(/\s+/).length > 6) return false
  if (!/^[A-Z(]/.test(t)) return false
  if (ENDS_SENTENCE.test(t) || LIST_START.test(t) || ORDERED_LIST.test(t)) return false
  if (/[,;]$/.test(t)) return false
  // Prefer labels that aren't clearly mid-sentence fragments
  if (/^(and|or|but|with|from|into|the)\b/i.test(t)) return false
  // Trailing function words ⇒ soft-wrapped prose, not a heading
  if (
    /\b(is|are|was|were|be|been|the|a|an|of|and|or|to|for|with|by|from|into|on|at|as|our|your|we)$/i.test(
      t,
    )
  ) {
    return false
  }
  return true
}

/** Strict headings: ALL CAPS / title-case / markdown — not loose short labels. */
function isStrictHeading(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed || trimmed.length > 90) return false
  if (ORDERED_LIST.test(trimmed) || LIST_START.test(trimmed)) return false
  if (/[.!?]$/.test(trimmed) && trimmed.split(/\s+/).length > 8) return false
  if (/^#{1,6}\s+/.test(trimmed)) return true
  if (/^(chapter|section)\s+\d+/i.test(trimmed)) return true
  if ((isAllCapsLabel(trimmed) || isMostlyCapsLabel(trimmed)) && trimmed.length >= 3) {
    return true
  }
  if (/=/.test(trimmed) && isMostlyCapsLabel(trimmed.replace(/=/g, ' '))) return true
  if (trimmed.endsWith(':') && trimmed.split(/\s+/).length <= 8) return true
  if (trimmed.split(/\s+/).length <= 8 && isTitleCasePhrase(trimmed.replace(/:$/, ''))) {
    return !ENDS_SENTENCE.test(trimmed)
  }
  return false
}

function formatBody(content: string): string {
  if (!content) return ''

  const lines = content.split('\n')
  const out: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const trimmed = raw.trim()

    if (!trimmed) {
      if (out.length === 0 || out[out.length - 1] !== '') out.push('')
      continue
    }

    if (PAGE_MARKER.test(trimmed)) continue

    // Ordered lists stay lists (never ## headings)
    if (ORDERED_LIST.test(trimmed)) {
      out.push(trimmed.replace(/^(\d+)[.)]\s+/, '$1. '))
      continue
    }

    // Promote ALL-CAPS / short title-case labels to ## headings
    if (shouldPromoteHeading(trimmed, lines[i + 1])) {
      const heading = normalizeHeadingText(trimmed)
      if (out.length && out[out.length - 1] !== '') out.push('')
      out.push(`## ${heading}`)
      out.push('')
      continue
    }

    // Normalize bullet markers
    if (/^[+•●▪◦]\s+/.test(trimmed)) {
      out.push(`- ${trimmed.replace(/^[+•●▪◦]\s+/, '')}`)
      continue
    }
    if (/^[-*]\s+/.test(trimmed)) {
      out.push(`- ${trimmed.replace(/^[-*]\s+/, '')}`)
      continue
    }

    out.push(trimmed)
  }

  return collapseDuplicateHeadings(
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/([^\n])\n(## )/g, '$1\n\n$2')
      .trim(),
  )
}

/** Drop repeated ## headings left by slide-deck page chrome. */
function collapseDuplicateHeadings(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let lastHeading = ''
  const seenChrome = new Set<string>()
  for (const line of lines) {
    const heading = /^##\s+(.+)$/.exec(line.trim())
    if (heading) {
      const key = heading[1].trim().toLowerCase().replace(/:$/, '')
      if (key === lastHeading) continue
      // Slide chrome that repeats as a section label (e.g. "Tone:")
      if (key.length <= 24 && seenChrome.has(key) && /^(tone|background|personality)$/i.test(key)) {
        continue
      }
      if (/^(tone|background|personality)$/i.test(key)) seenChrome.add(key)
      lastHeading = key
      out.push(line)
      continue
    }
    if (line.trim()) lastHeading = ''
    out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function shouldPromoteHeading(line: string, nextLine: string | undefined): boolean {
  // Never promote if the next line is a soft-wrap continuation
  const next = (nextLine ?? '').trim()
  if (next && /^[a-z(]/.test(next)) return false

  if (line.split(/\s+/).length > 10) return false

  if (isStrictHeading(line)) {
    if (!next) return true
    if (isStrictHeading(next) || ORDERED_LIST.test(next) || LIST_START.test(next)) return true
    if (next.length > 24 || /^[A-Z]/.test(next)) return true
    return isAllCapsLabel(line) || isMostlyCapsLabel(line)
  }

  // Loose short labels ("Job to be done") only when followed by capital prose body
  if (isShortLabelLine(line) && next && /^[A-Z]/.test(next) && next.length >= 40) {
    return true
  }
  return false
}

function normalizeHeadingText(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(chapter|section)\s+\d+[:.\-\s]*/i, '')
    .replace(/^\d+[\.\)]\s+/, '')
    .trim()
}
