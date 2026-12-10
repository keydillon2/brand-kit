import { brandKitDownloadName, friendlyFailure, kitFromMarkdown, packageBrandKitZip } from '@/lib/brand-kit'
import { brandLabel } from '@/lib/brand-kit/kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_MARKDOWN = 2_000_000

export async function POST(request: Request) {
  let body: { sourceName?: unknown; markdown?: unknown; sourceExtract?: unknown; pageCount?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: 'Could not read the kit. Try generating it again.' }, { status: 400 })
  }

  const markdown = typeof body.markdown === 'string' ? body.markdown.trim() : ''
  if (!markdown) {
    return Response.json({ error: 'The kit is empty. Generate it again before saving.' }, { status: 400 })
  }
  if (markdown.length > MAX_MARKDOWN) {
    return Response.json({ error: 'That kit is too large to save.' }, { status: 413 })
  }

  const sourceName = typeof body.sourceName === 'string' && body.sourceName.trim()
    ? body.sourceName.trim()
    : 'brand.pdf'
  const sourceExtract =
    typeof body.sourceExtract === 'string' && body.sourceExtract.trim()
      ? body.sourceExtract
      : '# Source extract\n\nThe original extract was not included with this save.\n'
  const pageCount = typeof body.pageCount === 'number' && body.pageCount > 0 ? Math.round(body.pageCount) : 1

  try {
    const kit = kitFromMarkdown({
      name: titleFromMarkdown(markdown) || brandLabel(sourceName),
      sourceName,
      pageCount,
      markdown,
      sourceExtract,
    })
    const zipBytes = await packageBrandKitZip(kit)
    const filename = brandKitDownloadName(sourceName)
    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Brand-Kit-Pages': String(pageCount),
        'X-Brand-Kit-Files': String(kit.sections.length),
      },
    })
  } catch (error) {
    const { message, status } = friendlyFailure(error)
    return Response.json({ error: message }, { status })
  }
}

function titleFromMarkdown(markdown: string): string {
  const match = /^#\s+(.+)$/m.exec(markdown)
  return match?.[1]?.trim() || ''
}
