export type BrandKitSectionId =
  | 'readme'
  | 'brand-kit'
  | 'summary'
  | 'project'
  | 'agents'
  | 'source'

export type BrandKitSection = {
  id: BrandKitSectionId
  title: string
  filename: string
  body: string
  matched: boolean
}

export type BrandKitResult = {
  sourceName: string
  pageCount: number
  sections: BrandKitSection[]
  generatedAt: string
}
