import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PDFParse } from 'pdf-parse'

export type ExtractedPdf = {
  text: string
  pageCount: number
  title?: string
}

let workerReady = false

/**
 * pdf-parse → pdfjs-dist loads `pdf.worker.mjs` dynamically. Next standalone
 * file tracing often keeps `pdf.mjs` but drops the worker; resolve an absolute
 * workerSrc so packaged Electron/Next can find it.
 */
function resolvePdfWorkerPath(): string {
  const cwdCandidate = path.join(
    process.cwd(),
    'node_modules',
    'pdfjs-dist',
    'legacy',
    'build',
    'pdf.worker.mjs',
  )
  if (fs.existsSync(cwdCandidate)) return cwdCandidate

  try {
    const require = createRequire(path.join(process.cwd(), 'package.json'))
    return require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
  } catch {
    throw new Error(
      `pdfjs worker missing (looked for ${cwdCandidate}). Rebuild the desktop app so pdfjs-dist/legacy/build is packaged.`,
    )
  }
}

export function ensurePdfWorker() {
  if (workerReady) return
  const workerPath = resolvePdfWorkerPath()
  PDFParse.setWorker(pathToFileURL(workerPath).href)
  workerReady = true
}

export async function extractPdfText(data: Uint8Array): Promise<ExtractedPdf> {
  ensurePdfWorker()
  const parser = new PDFParse({ data })
  try {
    const [textResult, infoResult] = await Promise.all([
      parser.getText(),
      parser.getInfo().catch(() => null),
    ])

    const text = (textResult.text ?? '').replace(/\u0000/g, '').trim()
    if (!text) {
      throw new Error(
        'Brand Kit could not find any text in this PDF. Scanned pages are pictures, so they need a text-based PDF.',
      )
    }

    const pageCount =
      textResult.pages?.length ||
      infoResult?.total ||
      Math.max(1, (text.match(/\f/g) ?? []).length + 1)

    const title =
      typeof infoResult?.info === 'object' &&
      infoResult.info &&
      'Title' in infoResult.info &&
      typeof (infoResult.info as { Title?: unknown }).Title === 'string'
        ? (infoResult.info as { Title: string }).Title
        : undefined

    return { text, pageCount, title }
  } finally {
    await parser.destroy().catch(() => undefined)
  }
}

/** Exposed for packaging checks / diagnostics. */
export function pdfWorkerPath(): string {
  return path.normalize(resolvePdfWorkerPath())
}
