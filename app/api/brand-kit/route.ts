import {
  brandKitDownloadName,
  extractPdfText,
  friendlyFailure,
  packageBrandKitZip,
  structureBrandKit,
} from '@/lib/brand-kit'
import { composeAgentKit } from '@/lib/brand-kit/thoughts'
import { MAX_PDF_BYTES, MAX_PDF_LABEL } from '@/lib/brand-kit/limits'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return Response.json(
      { error: 'Choose a PDF and try again.' },
      { status: 400 },
    )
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
    const extracted = await extractPdfText(buffer)
    const structured = structureBrandKit({
      text: extracted.text,
      sourceName: file.name || 'brand.pdf',
      pageCount: extracted.pageCount,
      documentTitle: extracted.title,
    })
    const { kit, mode } = await composeAgentKit(structured)
    const zipBytes = await packageBrandKitZip(kit)
    const filename = brandKitDownloadName(kit.sourceName)

    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Brand-Kit-Pages': String(kit.pageCount),
        'X-Brand-Kit-Files': String(kit.sections.length),
        'X-Brand-Kit-Cleanup': mode,
      },
    })
  } catch (error) {
    const { message, status } = friendlyFailure(error)
    return Response.json({ error: message }, { status })
  }
}
