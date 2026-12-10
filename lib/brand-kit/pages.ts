import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { layoutPage, type TextRun } from './layout'
import { encodePng, shrinkRgba } from './png'
import { pageNeedsPictureRead, type PageRead } from './sections'

type PdfItem = {
  str?: string
  transform?: number[]
  width?: number
  height?: number
}

type RawImage = {
  width?: number
  height?: number
  data?: Uint8Array | Uint8ClampedArray
  kind?: number
}

const MAX_VISION_PAGES = 8

export type ExtractedPages = {
  title?: string
  pageCount: number
  pages: PageRead[]
}

export async function extractPages(data: Uint8Array): Promise<ExtractedPages> {
  const { ensurePdfWorker } = await import('./extract')
  ensurePdfWorker()
  const loading = getDocument({ data: new Uint8Array(data), useSystemFonts: true })
  const doc = await loading.promise
  try {
    let title: string | undefined
    try {
      const info = await doc.getMetadata()
      const raw = info?.info as { Title?: unknown } | undefined
      if (typeof raw?.Title === 'string' && raw.Title.trim()) title = raw.Title.trim()
    } catch {
      title = undefined
    }

    const pages: PageRead[] = []
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number)
      try {
        const markdown = await readPageText(page)
        const needsPicture = pageNeedsPictureRead(markdown)
        pages.push({
          page: number,
          markdown,
          status: needsPicture ? 'unread' : 'text',
          note: needsPicture ? pictureNote(number, 'pending') : undefined,
        })
      } finally {
        page.cleanup()
      }
    }
    return { title, pageCount: doc.numPages, pages }
  } finally {
    await doc.destroy()
  }
}

/** Pull a PNG for picture pages. Does not call the model. */
export async function picturePngs(
  data: Uint8Array,
  pageNumbers: number[],
): Promise<Map<number, Uint8Array>> {
  const wanted = new Set(pageNumbers)
  if (wanted.size === 0) return new Map()
  const { ensurePdfWorker } = await import('./extract')
  ensurePdfWorker()
  const doc = await getDocument({ data: new Uint8Array(data), useSystemFonts: true }).promise
  const found = new Map<number, Uint8Array>()
  try {
    for (const number of wanted) {
      if (number < 1 || number > doc.numPages) continue
      const page = await doc.getPage(number)
      try {
        const png = await largestImagePng(page)
        if (png) found.set(number, png)
      } catch {
        /* The page stays flagged unread. */
      } finally {
        page.cleanup()
      }
    }
    return found
  } finally {
    await doc.destroy()
  }
}

export function pictureNote(
  page: number,
  reason: 'pending' | 'failed' | 'limit' | 'no-image',
): string {
  if (reason === 'failed') {
    return `Page ${page} looks like a picture. The AI provider could not read it.`
  }
  if (reason === 'limit') {
    return `Page ${page} looks like a picture. It was not sent because this PDF has many picture pages. It is listed so it is not forgotten.`
  }
  if (reason === 'no-image') {
    return `Page ${page} looks like a picture. Brand Kit could not pull an image out of the PDF.`
  }
  return `Page ${page} looks like a picture.`
}

export { MAX_VISION_PAGES }

async function readPageText(page: {
  getViewport: (options: { scale: number }) => { width: number; convertToViewportPoint: (x: number, y: number) => number[] }
  getTextContent: () => Promise<{ items: unknown[] }>
}): Promise<string> {
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const runs: TextRun[] = []
  for (const item of content.items) {
    const run = item as PdfItem
    if (!run.str || !run.transform) continue
    const [x, y] = viewport.convertToViewportPoint(run.transform[4] ?? 0, run.transform[5] ?? 0)
    runs.push({
      text: run.str,
      x,
      y,
      width: run.width ?? run.str.length * 4,
      height: run.height || 10,
    })
  }
  return layoutPage(runs, viewport.width)
}

async function largestImagePng(page: {
  getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>
  objs: { get: (name: string, callback: (data: RawImage | null) => void) => void }
  commonObjs: { get: (name: string, callback: (data: RawImage | null) => void) => void; has?: (name: string) => boolean }
}): Promise<Uint8Array | null> {
  const ops = await page.getOperatorList()
  let best: { pixels: number; png: Uint8Array } | null = null
  for (let index = 0; index < ops.fnArray.length; index += 1) {
    const fn = ops.fnArray[index]
    if (fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject) continue
    const arg = ops.argsArray[index]?.[0]
    if (typeof arg !== 'string') continue
    const store = page.commonObjs.has?.(arg) ? page.commonObjs : page.objs
    const image = await loadImage(store, arg)
    if (!image?.width || !image.height || !image.data) continue
    if (image.width < 120 || image.height < 120) continue
    const png = imageToPng(image)
    if (!png) continue
    const pixels = image.width * image.height
    if (!best || pixels > best.pixels) best = { pixels, png }
  }
  return best?.png ?? null
}

function loadImage(
  store: { get: (name: string, callback: (data: RawImage | null) => void) => void },
  name: string,
): Promise<RawImage | null> {
  return new Promise((resolve) => {
    try {
      store.get(name, (data) => resolve(data))
    } catch {
      resolve(null)
    }
  })
}

function imageToPng(image: RawImage): Uint8Array | null {
  const width = image.width ?? 0
  const height = image.height ?? 0
  const data = image.data
  if (!width || !height || !data) return null
  const rgba = toRgba(width, height, data)
  if (!rgba) return null
  const shrunk = shrinkRgba(width, height, rgba)
  return encodePng(shrunk.width, shrunk.height, shrunk.rgba)
}

function toRgba(width: number, height: number, data: Uint8Array | Uint8ClampedArray): Uint8Array | null {
  const pixels = width * height
  const bytes = data.length
  const rgba = new Uint8Array(pixels * 4)
  if (bytes === pixels * 4) {
    rgba.set(data.subarray(0, pixels * 4))
    return rgba
  }
  if (bytes === pixels * 3) {
    for (let index = 0; index < pixels; index += 1) {
      rgba[index * 4] = data[index * 3]
      rgba[index * 4 + 1] = data[index * 3 + 1]
      rgba[index * 4 + 2] = data[index * 3 + 2]
      rgba[index * 4 + 3] = 255
    }
    return rgba
  }
  if (bytes === pixels) {
    for (let index = 0; index < pixels; index += 1) {
      const gray = data[index]
      rgba[index * 4] = gray
      rgba[index * 4 + 1] = gray
      rgba[index * 4 + 2] = gray
      rgba[index * 4 + 3] = 255
    }
    return rgba
  }
  return null
}
