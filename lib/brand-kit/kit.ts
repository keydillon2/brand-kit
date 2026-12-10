import { BrandKitError } from './errors'
import { llmComplete, llmLook, resolveLlmConfig, type LlmConfig } from './llm'
import { MAX_VISION_PAGES, extractPages, pictureNote, picturePngs } from './pages'
import type { ExtractedPages } from './pages'
import {
  agentsFile,
  mergeModelSections,
  parseSectionJson,
  projectInstructions,
  readmeForKit,
  renderBrandKit,
  sectionsFromPages,
  sourceExtract,
  summaryFromKit,
  unreadLines,
} from './sections'
import type { PageRead, SectionBodies } from './sections'
import type { BrandKitResult, BrandKitSection } from './types'

const PICTURE_PROMPT = [
  'This is one page from a brand guideline PDF.',
  'Transcribe every rule, heading, list, and table you can see.',
  'If a color swatch has a printed hex code, include that code.',
  'If a swatch has no printed hex code, do not invent one. Say the hex was not printed.',
  'Use Markdown. Do not add advice that is not on the page.',
  'If the page is only a photo with no brand rules, say that in one sentence.',
].join(' ')

const ORGANIZE_SYSTEM = [
  'You organize a brand kit into JSON.',
  'Keys: overview, positioning, audience, voice, messaging, dos, colors, typography, logo, other.',
  'Each value is Markdown, without a top-level heading.',
  'Use only facts from the kit. Do not invent claims, audiences, fonts, or hex codes.',
  'If a section has no support, set it to "Not found in this PDF."',
  'Put leftover facts in other so nothing is dropped.',
  'Colors should be a Markdown table when names or hex codes are present.',
  'Return JSON only.',
].join(' ')

export type BuiltKit = {
  kit: BrandKitResult
  markdown: string
  sourceExtract: string
  warnings: string[]
  unreadPages: number[]
  mode: 'organized' | 'grouped'
}

export async function buildBrandKit(input: {
  data: Uint8Array
  sourceName: string
}): Promise<BuiltKit> {
  const config = resolveLlmConfig()
  if (!config) {
    throw new BrandKitError(
      'Add your AI key in Settings before building a kit. The key stays on this Mac.',
      401,
    )
  }

  const extracted = await extractPages(input.data)
  const warnings: string[] = []
  const pages = await readPictures(input.data, extracted, config, warnings)
  const name = brandLabel(input.sourceName, extracted.title)
  const local = sectionsFromPages(pages)
  const unread = unreadLines(pages)
  let sections = local
  let mode: BuiltKit['mode'] = 'grouped'

  try {
    const organized = await organizeSections(name, local, pages, config)
    if (organized) {
      sections = mergeModelSections(local, organized, sourceText(pages))
      mode = 'organized'
    } else {
      warnings.push('The model could not organize this kit. The sections were grouped from the PDF text instead.')
    }
  } catch (error) {
    if (error instanceof BrandKitError && (error.status === 401 || error.status === 403)) throw error
    warnings.push('The model could not organize this kit. The sections were grouped from the PDF text instead.')
  }

  const markdown = renderBrandKit(name, sections, unread)
  const extract = sourceExtract(input.sourceName, extracted.pageCount, pages)
  const kit = kitFromMarkdown({
    name,
    sourceName: input.sourceName,
    pageCount: extracted.pageCount,
    markdown,
    sourceExtract: extract,
  })
  return {
    kit,
    markdown,
    sourceExtract: extract,
    warnings,
    unreadPages: pages.filter((page) => page.status === 'unread').map((page) => page.page),
    mode,
  }
}

export function kitFromMarkdown(input: {
  name: string
  sourceName: string
  pageCount: number
  markdown: string
  sourceExtract: string
}): BrandKitResult {
  const sections: BrandKitSection[] = [
    {
      id: 'readme',
      title: 'README',
      filename: 'README.md',
      matched: true,
      body: readmeForKit(input.name, input.sourceName),
    },
    {
      id: 'brand-kit',
      title: 'Brand kit',
      filename: 'brand-kit.md',
      matched: true,
      body: input.markdown.endsWith('\n') ? input.markdown : `${input.markdown}\n`,
    },
    {
      id: 'summary',
      title: 'Summary',
      filename: 'summary.md',
      matched: true,
      body: summaryFromKit(input.markdown),
    },
    {
      id: 'project',
      title: 'Project instructions',
      filename: 'project-instructions.md',
      matched: true,
      body: projectInstructions(input.markdown),
    },
    {
      id: 'agents',
      title: 'AGENTS.md',
      filename: 'AGENTS.md',
      matched: true,
      body: agentsFile(input.markdown),
    },
    {
      id: 'source',
      title: 'Source extract',
      filename: '99-source-extract.md',
      matched: true,
      body: input.sourceExtract.endsWith('\n') ? input.sourceExtract : `${input.sourceExtract}\n`,
    },
  ]
  return {
    sourceName: input.sourceName,
    pageCount: input.pageCount,
    sections,
    generatedAt: new Date().toISOString(),
  }
}

export function brandLabel(sourceName: string, documentTitle?: string): string {
  return (
    documentTitle?.trim() ||
    sourceName.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim() ||
    'Brand'
  )
}

async function readPictures(
  data: Uint8Array,
  extracted: ExtractedPages,
  config: LlmConfig,
  warnings: string[],
): Promise<PageRead[]> {
  const pending = extracted.pages.filter((page) => page.status === 'unread').map((page) => page.page)
  const chosen = pending.slice(0, MAX_VISION_PAGES)
  const overflow = new Set(pending.slice(MAX_VISION_PAGES))
  const pngs = await picturePngs(data, chosen)
  const updates = new Map<number, PageRead>()

  for (const number of chosen) {
    const png = pngs.get(number)
    if (!png) {
      updates.set(number, notePage(number, 'no-image'))
      continue
    }
    try {
      const text = await llmLook(config, PICTURE_PROMPT, Buffer.from(png).toString('base64'))
      if (!text || pageLooksEmpty(text)) {
        updates.set(number, notePage(number, 'failed'))
        continue
      }
      updates.set(number, {
        page: number,
        status: 'picture',
        markdown: text,
        note: 'Read from a picture with your AI key.',
      })
    } catch (error) {
      if (error instanceof BrandKitError && (error.status === 401 || error.status === 403)) throw error
      warnings.push(pictureNote(number, 'failed'))
      updates.set(number, notePage(number, 'failed'))
    }
  }

  return extracted.pages.map((page) => {
    if (updates.has(page.page)) return updates.get(page.page) as PageRead
    if (overflow.has(page.page)) return notePage(page.page, 'limit')
    return page
  })
}

function notePage(page: number, reason: 'failed' | 'limit' | 'no-image'): PageRead {
  return {
    page,
    status: 'unread',
    markdown: '',
    note: pictureNote(page, reason),
  }
}

function pageLooksEmpty(text: string): boolean {
  return text.replace(/\s+/g, ' ').trim().length < 12
}

async function organizeSections(
  name: string,
  local: SectionBodies,
  pages: PageRead[],
  config: LlmConfig,
): Promise<Partial<SectionBodies> | null> {
  const draft = renderBrandKit(name, local, unreadLines(pages))
  const clipped = draft.length > 80_000 ? `${draft.slice(0, 80_000)}\n\n[truncated]` : draft
  const raw = await llmComplete(config, ORGANIZE_SYSTEM, clipped, {
    temperature: 0,
    json: true,
    maxTokens: 8000,
  })
  return parseSectionJson(raw)
}

function sourceText(pages: PageRead[]): string {
  return pages.map((page) => page.markdown).join('\n')
}
