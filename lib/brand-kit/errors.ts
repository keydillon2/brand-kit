export class BrandKitError extends Error {
  status: number

  constructor(message: string, status = 422) {
    super(message)
    this.name = 'BrandKitError'
    this.status = status
  }
}

/** Turn a pipeline failure into a sentence a person can act on. */
export function friendlyFailure(error: unknown): { message: string; status: number } {
  if (error instanceof BrandKitError) {
    return { message: error.message, status: error.status }
  }

  const raw = error instanceof Error ? error.message : ''

  if (/password|encrypted/i.test(raw)) {
    return {
      message: 'This PDF is locked with a password. Remove the password and try again.',
      status: 422,
    }
  }

  if (/could not find any text|no extractable text|scanned/i.test(raw)) {
    return {
      message:
        'Brand Kit could not find any text in this PDF. Scanned pages are pictures, so they need a text-based PDF.',
      status: 422,
    }
  }

  if (/pdfjs worker missing|worker missing/i.test(raw)) {
    return {
      message: 'Brand Kit is missing a piece it needs to read PDFs. Reinstall the app and try again.',
      status: 500,
    }
  }

  if (/invalid pdf|pdf header|format error|xref|couldn't read|could not read/i.test(raw)) {
    return {
      message: 'Brand Kit could not read that PDF. Use a normal text PDF, not a damaged file.',
      status: 422,
    }
  }

  return {
    message: 'Brand Kit could not build a kit from that PDF. Try a different file.',
    status: 422,
  }
}
