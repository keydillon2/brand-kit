/**
 * Server-side call to the model the user chose.
 * The key comes from the environment: the Mac app injects it from the Keychain,
 * and `npm run dev` can read it from a gitignored .env.local.
 * Nothing here is committed, and the key is never returned to the page.
 */

import { BrandKitError } from './errors'

export type LlmConfig =
  | { provider: 'openai'; apiKey: string; baseUrl: string; model: string }
  | { provider: 'anthropic'; apiKey: string; model: string }

const OPENAI_DEFAULT_MODEL = 'gpt-4o-mini'
const ANTHROPIC_DEFAULT_MODEL = 'claude-haiku-4-5-20251001'

export function resolveLlmConfig(
  env: Record<string, string | undefined> = process.env,
): LlmConfig | null {
  const openai = env.OPENAI_API_KEY?.trim()
  const anthropic = env.ANTHROPIC_API_KEY?.trim()
  const requested = env.BRAND_KIT_LLM_MODEL?.trim()

  if (openai) {
    const baseUrl = (env.BRAND_KIT_LLM_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(
      /\/$/,
      '',
    )
    return {
      provider: 'openai',
      apiKey: openai,
      baseUrl,
      model: requested || OPENAI_DEFAULT_MODEL,
    }
  }

  if (anthropic) {
    return {
      provider: 'anthropic',
      apiKey: anthropic,
      model: requested || ANTHROPIC_DEFAULT_MODEL,
    }
  }

  return null
}

export async function llmLook(config: LlmConfig, prompt: string, pngBase64: string): Promise<string> {
  if (config.provider === 'anthropic') {
    return anthropicLook(config.apiKey, config.model, prompt, pngBase64)
  }
  return openaiLook(config.baseUrl, config.apiKey, config.model, prompt, pngBase64)
}

export async function llmComplete(
  config: LlmConfig,
  system: string,
  user: string,
  options: { temperature?: number; json?: boolean; maxTokens?: number } = {},
): Promise<string> {
  const temperature = options.temperature ?? 0
  const maxTokens = options.maxTokens ?? 4096
  if (config.provider === 'anthropic') {
    return anthropicComplete(config.apiKey, config.model, system, user, temperature, maxTokens)
  }
  return openaiComplete(
    config.baseUrl,
    config.apiKey,
    config.model,
    system,
    user,
    temperature,
    maxTokens,
    options.json === true,
  )
}

function friendlyHttpError(status: number, detail: string): BrandKitError {
  if (status === 401 || status === 403) {
    return new BrandKitError(
      'The AI provider rejected that key. Open Settings and paste the key again.',
      401,
    )
  }
  if (status === 429) {
    return new BrandKitError(
      'The AI provider is busy, or the key is out of credit. Wait a moment and try again.',
      429,
    )
  }
  if (status === 404 || /model/i.test(detail)) {
    return new BrandKitError(
      'That model name was not accepted. In Settings, clear the model box to use the default.',
      422,
    )
  }
  return new BrandKitError(
    'The AI provider could not finish this kit. Check your connection and try again.',
    502,
  )
}

function redact(text: string, apiKey: string): string {
  if (!apiKey) return text
  return text.split(apiKey).join('[key]')
}

async function readErrorDetail(res: Response, apiKey: string): Promise<string> {
  const detail = await res.text().catch(() => '')
  return redact(detail, apiKey).slice(0, 300)
}

async function openaiComplete(
  baseUrl: string,
  apiKey: string,
  model: string,
  system: string,
  user: string,
  temperature: number,
  maxTokens: number,
  json: boolean,
): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(120_000),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new BrandKitError('The AI provider took too long. Try again.', 504)
    }
    throw new BrandKitError(
      'Brand Kit could not reach the AI provider. Check your connection and try again.',
      502,
    )
  }

  if (!res.ok) {
    const detail = await readErrorDetail(res, apiKey)
    console.warn(`[brand-kit] model HTTP ${res.status}: ${detail}`)
    throw friendlyHttpError(res.status, detail)
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content?.trim()
  if (!content) {
    throw new BrandKitError('The AI provider sent back an empty response. Try again.', 502)
  }
  return content
}

async function openaiLook(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
  pngBase64: string,
): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 2500,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}` } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new BrandKitError('The AI provider took too long to read a picture page.', 504)
    }
    throw new BrandKitError(
      'Brand Kit could not reach the AI provider to read a picture page.',
      502,
    )
  }
  if (!res.ok) {
    const detail = await readErrorDetail(res, apiKey)
    console.warn(`[brand-kit] picture HTTP ${res.status}: ${detail}`)
    throw friendlyHttpError(res.status, detail)
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  return data.choices?.[0]?.message?.content?.trim() || ''
}

async function anthropicLook(
  apiKey: string,
  model: string,
  prompt: string,
  pngBase64: string,
): Promise<string> {
  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2500,
        temperature: 0,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: 'image/png', data: pngBase64 },
              },
              { type: 'text', text: prompt },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new BrandKitError('The AI provider took too long to read a picture page.', 504)
    }
    throw new BrandKitError(
      'Brand Kit could not reach the AI provider to read a picture page.',
      502,
    )
  }
  if (!res.ok) {
    const detail = await readErrorDetail(res, apiKey)
    console.warn(`[brand-kit] picture HTTP ${res.status}: ${detail}`)
    throw friendlyHttpError(res.status, detail)
  }
  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>
  }
  return data.content?.find((block) => block.type === 'text')?.text?.trim() || ''
}

async function anthropicComplete(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  temperature: number,
  maxTokens: number,
): Promise<string> {
  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        system,
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(120_000),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new BrandKitError('The AI provider took too long. Try again.', 504)
    }
    throw new BrandKitError(
      'Brand Kit could not reach the AI provider. Check your connection and try again.',
      502,
    )
  }

  if (!res.ok) {
    const detail = await readErrorDetail(res, apiKey)
    console.warn(`[brand-kit] model HTTP ${res.status}: ${detail}`)
    throw friendlyHttpError(res.status, detail)
  }

  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>
  }
  const text = data.content?.find((block) => block.type === 'text')?.text?.trim()
  if (!text) {
    throw new BrandKitError('The AI provider sent back an empty response. Try again.', 502)
  }
  return text
}
