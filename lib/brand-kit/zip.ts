import JSZip from 'jszip'
import type { BrandKitResult } from './types'

export async function packageBrandKitZip(kit: BrandKitResult): Promise<Uint8Array> {
  const zip = new JSZip()
  const folderName = kit.sourceName.replace(/\.pdf$/i, '').replace(/[^\w\-]+/g, '-').toLowerCase() || 'brand-kit'
  const root = zip.folder(`${folderName}-brand-kit`)
  if (!root) throw new Error('Failed to create zip folder')

  for (const section of kit.sections) {
    root.file(section.filename, section.body)
  }

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
  return bytes
}

export function brandKitDownloadName(sourceName: string): string {
  const base = sourceName.replace(/\.pdf$/i, '').replace(/[^\w\-]+/g, '-').toLowerCase() || 'brand-kit'
  return `${base}-brand-kit.zip`
}
