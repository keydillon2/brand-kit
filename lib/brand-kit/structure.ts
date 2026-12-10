import { cleanupExtractedText } from './cleanup'
import { buildDocumentMarkdown, type SourceBlock } from './outline'
import type { BrandKitResult, BrandKitSection } from './types'

export type StructureOptions = {
  text: string
  sourceName: string
  pageCount: number
  documentTitle?: string
}

function brandLabel(sourceName: string, documentTitle?: string): string {
  return (
    documentTitle?.trim() ||
    sourceName.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim() ||
    'Brand'
  )
}

export function structureBrandKit(input: StructureOptions): BrandKitResult & {
  cleanupStats?: ReturnType<typeof cleanupExtractedText>['stats']
  blocks: SourceBlock[]
} {
  const { text, stats: cleanupStats } = cleanupExtractedText(input.text)
  const { markdown, headings, blocks } = buildDocumentMarkdown(text)
  const name = brandLabel(input.sourceName, input.documentTitle)
  const pages = `${input.pageCount} page${input.pageCount === 1 ? '' : 's'}`

  const readmeBody = [
    `# ${name}`,
    '',
    `Generated from \`${input.sourceName}\` on ${new Date().toISOString().slice(0, 10)}.`,
    '',
    'The wording is the PDF’s wording. `document.md` keeps deck order, collapses repeated slide headers, and leaves names and roles as lines.',
    '',
    '## Contents',
    '',
    '- [Document](./document.md)',
    '- [Source extract](./99-source-extract.md)',
    '',
    headings.length
      ? ['## Sections in the document', '', ...headings.map((heading) => `- ${heading}`), ''].join('\n')
      : '',
  ]
    .filter((part) => part !== '')
    .join('\n')

  const documentSection: BrandKitSection = {
    id: 'document',
    title: 'Document',
    filename: 'document.md',
    matched: true,
    body: `# ${name}\n\n${markdown}`,
  }

  const sourceSection: BrandKitSection = {
    id: 'source',
    title: 'Source extract',
    filename: '99-source-extract.md',
    matched: true,
    body: [
      '# Source extract',
      '',
      `Extracted from \`${input.sourceName}\` (${pages}).`,
      'Soft line-wraps are joined and page numbers are removed. Nothing here is rewritten.',
      '',
      text,
      '',
    ].join('\n'),
  }

  const readmeSection: BrandKitSection = {
    id: 'readme',
    title: 'README',
    filename: 'README.md',
    matched: true,
    body: readmeBody.endsWith('\n') ? readmeBody : `${readmeBody}\n`,
  }

  return {
    sourceName: input.sourceName,
    pageCount: input.pageCount,
    sections: [readmeSection, documentSection, sourceSection],
    generatedAt: new Date().toISOString(),
    cleanupStats,
    blocks,
  }
}
