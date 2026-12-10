import { cleanupExtractedText } from './cleanup'
import { brandLabel, kitFromMarkdown } from './kit'
import {
  renderBrandKit,
  sectionsFromPages,
  sourceExtract,
  unreadLines,
  type PageRead,
} from './sections'
import type { BrandKitResult } from './types'

export type StructureOptions = {
  text: string
  sourceName: string
  pageCount: number
  documentTitle?: string
}

/** Group already-extracted text into the standard kit. Used when pages were cleaned without a model. */
export function structureBrandKit(input: StructureOptions): BrandKitResult {
  const { text } = cleanupExtractedText(input.text)
  const page: PageRead = {
    page: 1,
    markdown: text,
    status: text.trim() ? 'text' : 'unread',
    note: text.trim() ? undefined : 'Page 1 could not be read.',
  }
  const name = brandLabel(input.sourceName, input.documentTitle)
  const markdown = renderBrandKit(name, sectionsFromPages([page]), unreadLines([page]))
  return kitFromMarkdown({
    name,
    sourceName: input.sourceName,
    pageCount: input.pageCount,
    markdown,
    sourceExtract: sourceExtract(input.sourceName, input.pageCount, [page]),
  })
}
