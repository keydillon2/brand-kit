/**
 * Turn positioned PDF text into Markdown.
 * Columns are read one at a time. Wide gaps on a line become table cells.
 * y is distance from the top of the page.
 */

export type TextRun = {
  text: string
  x: number
  y: number
  width: number
  height: number
}

type Chunk = { text: string; x: number; width: number }

const PAGE_MARKER = /^(?:--\s*\d+\s+of\s+\d+\s*--|\d{1,3}\.?)$/

export function layoutPage(runs: TextRun[], pageWidth: number): string {
  const usable = runs
    .map((run) => ({ ...run, text: run.text.replace(/\s+/g, ' ').trim() }))
    .filter((run) => run.text.length > 0)
  if (usable.length === 0) return ''

  const lines = clusterLines(usable)
  if (looksLikeTable(lines)) {
    return markdownTable(lines.filter((line) => line.length >= 2))
  }
  const columns = splitColumns(lines, pageWidth)
  const parts = columns.map((column) => renderColumn(column)).filter(Boolean)
  return parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
}

function clusterLines(runs: TextRun[]): Chunk[][] {
  const sorted = [...runs].sort((a, b) => a.y - b.y || a.x - b.x)
  const groups: TextRun[][] = []
  for (const run of sorted) {
    const current = groups[groups.length - 1]
    const height = Math.max(run.height || 10, 8)
    const anchor = current?.[0]
    if (!anchor || Math.abs(anchor.y - run.y) > height * 0.65) {
      groups.push([run])
    } else {
      current.push(run)
    }
  }
  return groups.map((group) => chunksOnLine(group.sort((a, b) => a.x - b.x)))
}

function chunksOnLine(runs: TextRun[]): Chunk[] {
  const chunks: Chunk[] = []
  for (const run of runs) {
    const previous = chunks[chunks.length - 1]
    const gap = previous ? run.x - (previous.x + previous.width) : 999
    const close = gap < Math.max(10, (run.height || 10) * 0.8)
    if (previous && close) {
      const spacer = /\s$/.test(previous.text) || /^\s/.test(run.text) ? '' : ' '
      previous.text = `${previous.text}${spacer}${run.text}`
      previous.width = run.x + run.width - previous.x
    } else {
      chunks.push({ text: run.text, x: run.x, width: run.width })
    }
  }
  return chunks.filter((chunk) => !PAGE_MARKER.test(chunk.text.trim()))
}

function looksLikeTable(lines: Chunk[][]): boolean {
  const filled = lines.filter((line) => line.length > 0)
  const multi = filled.filter((line) => line.length >= 2 && isWideRow(line))
  if (multi.length < 2) return false
  const count = multi[0].length
  if (!multi.every((line) => line.length === count)) return false
  return multi.length >= filled.length * 0.6
}

function splitColumns(lines: Chunk[][], pageWidth: number): Chunk[][][] {
  const multi = lines.filter((line) => line.length >= 2)
  if (multi.length < 2 || pageWidth < 200) return [lines]

  let bestX = 0
  let bestVotes = 0
  const step = Math.max(8, pageWidth / 40)
  for (let x = pageWidth * 0.28; x <= pageWidth * 0.72; x += step) {
    const votes = multi.filter((line) => lineHasGapAt(line, x, pageWidth)).length
    if (votes > bestVotes) {
      bestVotes = votes
      bestX = x
    }
  }
  if (bestVotes < Math.ceil(multi.length * 0.6)) return [lines]

  const left = lines.map((line) => line.filter((chunk) => chunk.x + chunk.width <= bestX + 6))
  const right = lines.map((line) => line.filter((chunk) => chunk.x >= bestX - 6))
  const columns = [left, right]
    .map((column) => column.filter((line) => line.length > 0))
    .filter((column) => column.length > 0)
  return columns.length > 1 ? columns : [lines]
}

function lineHasGapAt(line: Chunk[], x: number, pageWidth: number): boolean {
  const minGap = Math.max(36, pageWidth * 0.08)
  for (let i = 0; i < line.length - 1; i += 1) {
    const end = line[i].x + line[i].width
    const start = line[i + 1].x
    if (start - end >= minGap && end <= x && start >= x) return true
  }
  return false
}

function renderColumn(lines: Chunk[][]): string {
  const out: string[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line.length >= 2 && isWideRow(line)) {
      let end = index + 1
      while (end < lines.length && lines[end].length === line.length && isWideRow(lines[end])) end += 1
      if (end - index >= 2) {
        out.push(markdownTable(lines.slice(index, end)))
        index = end
        continue
      }
    }
    const text = line.map((chunk) => chunk.text).join(' | ')
    if (!text.trim()) {
      index += 1
      continue
    }
    out.push(isHeadingLine(text, lines[index + 1]) ? `## ${text.replace(/:$/, '')}` : text)
    index += 1
  }
  return out.join('\n').trim()
}

function isWideRow(line: Chunk[]): boolean {
  for (let i = 0; i < line.length - 1; i += 1) {
    if (line[i + 1].x - (line[i].x + line[i].width) > 24) return true
  }
  return false
}

function markdownTable(rows: Chunk[][]): string {
  const cells = rows.map((row) => row.map((chunk) => chunk.text.replace(/\|/g, '\\|')))
  const header = cells[0]
  const divider = header.map(() => '---')
  const body = cells.slice(1)
  return [
    `| ${header.join(' | ')} |`,
    `| ${divider.join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function isHeadingLine(text: string, next: Chunk[] | undefined): boolean {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > 70) return false
  if (/[.!?]$/.test(trimmed) && trimmed.split(/\s+/).length > 4) return false
  const letters = trimmed.replace(/[^A-Za-z]/g, '')
  const caps = letters.length > 0 && letters === letters.toUpperCase() && letters.length >= 3
  const nextText = next?.map((chunk) => chunk.text).join(' ') ?? ''
  if (caps) return true
  if (/:$/.test(trimmed) && trimmed.split(/\s+/).length <= 8) return true
  return (
    trimmed.split(/\s+/).length <= 6 &&
    /^[A-Z]/.test(trimmed) &&
    nextText.length >= 40 &&
    !/^[A-Z0-9 .'-]{3,}$/.test(nextText)
  )
}
