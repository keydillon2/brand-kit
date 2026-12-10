import { resolveLlmConfig } from '@/lib/brand-kit/llm'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Says whether a key is configured. Never returns the key. */
export function GET() {
  const config = resolveLlmConfig()
  return Response.json({
    hasKey: Boolean(config),
    provider: config?.provider ?? null,
    model: config?.model ?? '',
    saveDirectory: null,
    storage: 'environment' as const,
  })
}
