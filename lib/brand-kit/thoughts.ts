/**
 * Turns ordered slide blocks into agent instructions.
 * Runs inside Generate. The screen never mentions it.
 * Say-this lines always come from the extract. A thought is kept only when
 * every content word and number already appears in that block.
 */

import { BrandKitError } from './errors'
import { llmComplete, resolveLlmConfig, type LlmConfig } from './llm'
import type { SourceBlock } from './outline'
import type { BrandKitResult } from './types'

export type ThoughtMode = 'thoughts' | 'extract'

const GLUE = new Set(
  `a an the and or of to for in on at by with from as is are was were be been being
   this that these those it its their they them we our you your should must can
   will would into about than then so if when who what how not no do does did
   has have had but because into over under also just only than`.split(/\s+/),
)

const SYSTEM = [
  'You turn slide fragments into finished thoughts for another agent.',
  'Return JSON only: {"blocks":[{"thought":"","incomplete":false}]}.',
  'The array length and order must match the input blocks.',
  'A thought is one or two sentences that say only what that block already says.',
  'You may add function words to make a sentence.',
  'You may join labels such as GET, TO, and BY into one instruction when those labels are in the block.',
  'Do not add a claim, audience, proof, number, or name that is not in the block.',
  'If the block is only a name, a date, a role, or cannot become a sentence without a new fact, set incomplete to true and thought to "".',
].join(' ')

type ModelBlock = { thought?: unknown; incomplete?: unknown }

export async function composeAgentKit<T extends BrandKitResult & { blocks?: SourceBlock[] }>(
  kit: T,
): Promise<{ kit: T; mode: ThoughtMode }> {
  const blocks = kit.blocks ?? []
  const config = resolveLlmConfig()
  if (!config) {
    throw new BrandKitError(
      'Add your AI key in Settings before building a kit. The key stays on this Mac.',
      401,
    )
  }
  if (blocks.length === 0) {
    throw new BrandKitError('This PDF did not contain enough text to build a kit.', 422)
  }

  try {
    const completed = await completeInBatches(blocks, config)
    const title = documentTitle(kit)
    const sections = kit.sections.map((section) => {
      if ((section.id as string) === 'document') {
        return { ...section, body: `${title}\n\n${renderThoughts(completed)}` }
      }
      if ((section.id as string) === 'readme') {
        return { ...section, body: agentReadme(title.replace(/^#\s+/, ''), kit.sourceName) }
      }
      return section
    })
    return { kit: { ...kit, sections }, mode: 'thoughts' }
  } catch (error) {
    if (error instanceof BrandKitError) throw error
    throw new BrandKitError(
      'The AI provider could not finish this kit. Check your key in Settings and try again.',
      502,
    )
  }
}

export function applyModelThoughts(blocks: SourceBlock[], raw: string): { thought: string; incomplete: boolean }[] {
  const parsed = parseBlocks(raw)
  return blocks.map((block, index) => {
    const model = parsed[index]
    const source = blockSource(block)
    const thought = typeof model?.thought === 'string' ? model.thought.trim() : ''
    const markedIncomplete = model?.incomplete === true
    if (!thought || markedIncomplete || !thoughtIsFaithful(thought, source)) {
      return { thought: '', incomplete: true }
    }
    return { thought, incomplete: false }
  })
}

async function completeInBatches(blocks: SourceBlock[], config: LlmConfig) {
  const completed: { thought: string; incomplete: boolean }[] = []
  for (const batch of chunkBlocks(blocks)) {
    const user = JSON.stringify({
      blocks: batch.map((block, index) => ({
        index,
        heading: block.heading,
        lines: block.lines,
      })),
    })
    const raw = await llmComplete(config, SYSTEM, user, {
      temperature: 0,
      json: true,
      maxTokens: 8000,
    })
    const applied = applyModelThoughts(batch, raw)
    if (!raw.includes('"blocks"')) throw new Error('Thought response was not JSON')
    completed.push(...applied)
  }
  return blocks.map((block, index) => ({
    block,
    ...(completed[index] ?? { thought: '', incomplete: true }),
  }))
}

function chunkBlocks(blocks: SourceBlock[]): SourceBlock[][] {
  const batches: SourceBlock[][] = []
  let current: SourceBlock[] = []
  let chars = 0
  for (const block of blocks) {
    const size = blockSource(block).length + (block.heading?.length ?? 0)
    if (current.length >= 12 || (current.length > 0 && chars + size > 6000)) {
      batches.push(current)
      current = []
      chars = 0
    }
    current.push(block)
    chars += size
  }
  if (current.length) batches.push(current)
  return batches
}

function parseBlocks(raw: string): ModelBlock[] {
  try {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start === -1 || end === -1) return []
    const data = JSON.parse(raw.slice(start, end + 1)) as { blocks?: ModelBlock[] }
    return Array.isArray(data.blocks) ? data.blocks : []
  } catch {
    return []
  }
}

function blockSource(block: SourceBlock): string {
  return [block.heading ?? '', ...block.lines].filter(Boolean).join('\n')
}

export function thoughtIsFaithful(thought: string, source: string): boolean {
  const folded = source.toLowerCase()
  const tokens = thought.toLowerCase().match(/[a-z0-9][a-z0-9'’-]*|\d[\d,]*/g) ?? []
  for (const token of tokens) {
    if (GLUE.has(token)) continue
    if (!folded.includes(token)) return false
  }
  return true
}

function renderThoughts(
  items: { block: SourceBlock; thought: string; incomplete: boolean }[],
): string {
  const parts: string[] = []
  for (const item of items) {
    const heading = item.block.heading || 'Passage'
    const say = item.block.lines.map((line) => `> ${line}`).join('\n')
    const body = item.incomplete
      ? '**Incomplete.** These lines do not finish a thought without adding something that is not here.'
      : `**Thought.** ${item.thought}`
    const quoted = say ? `\n\n**Say this.**\n\n${say}` : ''
    parts.push(`## ${heading}\n\n${body}${quoted}`)
  }
  return parts.join('\n\n').trim() + '\n'
}

function documentTitle(kit: BrandKitResult): string {
  const document = kit.sections.find((section) => (section.id as string) === 'document')
  const match = document?.body.match(/^# .+$/m)
  return match?.[0] ?? '# Brand'
}

function agentReadme(name: string, sourceName: string): string {
  return [
    `# ${name}`,
    '',
    `Generated from \`${sourceName}\`.`,
    '',
    'Hand this folder to an agent.',
    '',
    '## How to use this kit',
    '',
    '1. Read `document.md`.',
    '2. Treat each **Thought** as the instruction.',
    '3. Quote **Say this** when the words must stay exact.',
    '4. If a block is **Incomplete**, do not finish it.',
    '',
    '## Contents',
    '',
    '- [Document](./document.md)',
    '- [Source extract](./99-source-extract.md)',
    '',
    '`99-source-extract.md` is the PDF text, for checking a thought. It is not the instruction.',
    '',
  ].join('\n')
}
