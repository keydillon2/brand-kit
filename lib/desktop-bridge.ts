export type KeyProvider = 'openai' | 'anthropic'

export type KeyStatus = {
  hasKey: boolean
  provider: KeyProvider | null
  model: string
  saveDirectory: string | null
  storage: 'keychain' | 'environment'
}

export type SaveZipResult = {
  canceled: boolean
  filePath?: string
}

export type BrandKitDesktop = {
  platform: string
  getVersion: () => Promise<string>
  checkForUpdates: () => Promise<unknown>
  getStatus: () => Promise<KeyStatus>
  saveKey: (input: {
    provider: KeyProvider
    apiKey: string
    model?: string
  }) => Promise<KeyStatus>
  clearKey: () => Promise<KeyStatus>
  saveZip: (input: { filename: string; bytes: Uint8Array }) => Promise<SaveZipResult>
  showInFolder: (filePath: string) => Promise<void>
  openExternal: (url: string) => Promise<void>
  onOpenSettings: (callback: () => void) => () => void
}

export function desktopApi(): BrandKitDesktop | null {
  if (typeof window === 'undefined') return null
  const api = (window as Window & { brandKitDesktop?: BrandKitDesktop }).brandKitDesktop
  return api?.getStatus ? api : null
}

export async function loadKeyStatus(): Promise<KeyStatus> {
  const desktop = desktopApi()
  if (desktop) return desktop.getStatus()
  const res = await fetch('/api/status', { cache: 'no-store' })
  if (!res.ok) {
    throw new Error('Brand Kit could not read its settings. Quit and open it again.')
  }
  return (await res.json()) as KeyStatus
}
