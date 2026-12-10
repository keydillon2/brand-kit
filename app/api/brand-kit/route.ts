import { brandKitDownloadName, buildBrandKit, friendlyFailure } from '@/lib/brand-kit'
import { MAX_PDF_BYTES, MAX_PDF_LABEL } from '@/lib/brand-kit/limits'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return Response.json({ error: 'Choose a PDF and try again.' }, { status: 400 })
  }

  const file = form.get('file')
  if (!(file instanceof File)) {
    return Response.json({ error: 'Choose a PDF and try again.' }, { status: 400 })
  }

  const namedPdf = file.name.toLowerCase().endsWith('.pdf')
  const oddType =
    Boolean(file.type) &&
    file.type !== 'application/pdf' &&
    file.type !== 'application/octet-stream'
  if (oddType && !namedPdf) {
    return Response.json({ error: 'Brand Kit can only read PDF files.' }, { status: 400 })
  }

  if (file.size <= 0) {
    return Response.json({ error: 'That PDF is empty.' }, { status: 400 })
  }

  if (file.size > MAX_PDF_BYTES) {
    return Response.json({ error: `PDF must be ${MAX_PDF_LABEL} or smaller.` }, { status: 413 })
  }

  try {
    const buffer = new Uint8Array(await file.arrayBuffer())
    const sourceName = file.name || 'brand.pdf'
    const built = await buildBrandKit({ data: buffer, sourceName })
    return Response.json({
      sourceName,
      downloadName: brandKitDownloadName(sourceName),
      markdown: built.markdown,
      sourceExtract: built.sourceExtract,
      pageCount: built.kit.pageCount,
      unreadPages: built.unreadPages,
      warnings: built.warnings,
      mode: built.mode,
    })
  } catch (error) {
    const { message, status } = friendlyFailure(error)
    return Response.json({ error: message }, { status })
  }
}
