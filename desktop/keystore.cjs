'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { app, safeStorage } = require('electron')

const SECRET_NAME = 'api-key.bin'
const SETTINGS_NAME = 'settings.json'

function userDir() {
  return app.getPath('userData')
}

function secretPath() {
  return path.join(userDir(), SECRET_NAME)
}

function settingsPath() {
  return path.join(userDir(), SETTINGS_NAME)
}

function emptySettings() {
  return { provider: null, model: '', saveDirectory: null }
}

function readSettings() {
  try {
    const data = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'))
    const provider = data.provider === 'anthropic' || data.provider === 'openai' ? data.provider : null
    const model = typeof data.model === 'string' ? data.model.trim() : ''
    const saveDirectory =
      typeof data.saveDirectory === 'string' && data.saveDirectory.trim()
        ? data.saveDirectory
        : null
    return { provider, model, saveDirectory }
  } catch {
    return emptySettings()
  }
}

function writeSettings(settings) {
  fs.mkdirSync(userDir(), { recursive: true })
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 })
}

function readSecret() {
  if (!fs.existsSync(secretPath())) return null
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('The macOS Keychain is not available, so Brand Kit cannot read the saved key.')
  }
  try {
    const apiKey = safeStorage.decryptString(fs.readFileSync(secretPath())).trim()
    return apiKey || null
  } catch {
    fs.rmSync(secretPath(), { force: true })
    return null
  }
}

function status() {
  const settings = readSettings()
  let apiKey = null
  try {
    apiKey = readSecret()
  } catch (error) {
    throw error
  }
  const hasKey = Boolean(apiKey && settings.provider)
  return {
    hasKey,
    provider: hasKey ? settings.provider : null,
    model: hasKey ? settings.model : '',
    saveDirectory: settings.saveDirectory,
    storage: 'keychain',
  }
}

function assertKeyShape(provider, apiKey) {
  if (provider !== 'openai' && provider !== 'anthropic') {
    throw new Error('Choose OpenAI or Anthropic.')
  }
  if (!apiKey || apiKey.length < 20 || apiKey.length > 400 || /\s/.test(apiKey)) {
    throw new Error('That does not look like an API key. Paste the whole key with no spaces.')
  }
  if (provider === 'openai' && apiKey.startsWith('sk-ant-')) {
    throw new Error('That looks like an Anthropic key. Choose Anthropic, or paste an OpenAI key.')
  }
  if (provider === 'anthropic' && !apiKey.startsWith('sk-ant-')) {
    throw new Error('Anthropic keys start with sk-ant-. Choose OpenAI if this key is from OpenAI.')
  }
}

function assertModel(model) {
  if (!model) return ''
  if (!/^[A-Za-z0-9_.:/-]{1,80}$/.test(model)) {
    throw new Error('That model name looks wrong. Leave the box blank to use the default.')
  }
  return model
}

async function checkResponse(res, providerName) {
  if (res.status === 401 || res.status === 403) {
    throw new Error(`${providerName} rejected that key. Copy a new key and try again.`)
  }
  if (res.status === 429) {
    throw new Error(`${providerName} is busy right now. Wait a moment and try again.`)
  }
}

async function verifyApiKey(provider, apiKey) {
  const providerName = provider === 'anthropic' ? 'Anthropic' : 'OpenAI'
  const url =
    provider === 'anthropic'
      ? 'https://api.anthropic.com/v1/models'
      : 'https://api.openai.com/v1/models'
  const headers =
    provider === 'anthropic'
      ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
      : { Authorization: `Bearer ${apiKey}` }

  let res
  try {
    res = await fetch(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new Error(
      `Could not reach ${providerName} to check that key. Check your internet connection and try again.`,
    )
  }

  await checkResponse(res, providerName)
  await res.arrayBuffer().catch(() => undefined)

  if (provider === 'anthropic' && res.status === 404) {
    await verifyAnthropicWithMessage(apiKey)
    return
  }

  if (!res.ok) {
    throw new Error(`Could not check that key with ${providerName}. Try again in a moment.`)
  }
}

async function verifyAnthropicWithMessage(apiKey) {
  let res
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1,
        messages: [{ role: 'user', content: 'hi' }],
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new Error(
      'Could not reach Anthropic to check that key. Check your internet connection and try again.',
    )
  }
  await checkResponse(res, 'Anthropic')
  await res.arrayBuffer().catch(() => undefined)
  // 400 means Anthropic accepted the key and rejected the tiny test message or model.
  if (res.status === 400 || res.ok) return
  throw new Error('Could not check that key with Anthropic. Try again in a moment.')
}

async function saveKey(input) {
  const provider = input?.provider
  const apiKey = String(input?.apiKey || '').trim()
  const model = assertModel(String(input?.model || '').trim())
  assertKeyShape(provider, apiKey)
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('The macOS Keychain is not available, so Brand Kit cannot store a key on this Mac.')
  }
  await verifyApiKey(provider, apiKey)
  const settings = readSettings()
  settings.provider = provider
  settings.model = model
  fs.mkdirSync(userDir(), { recursive: true })
  fs.writeFileSync(secretPath(), safeStorage.encryptString(apiKey), { mode: 0o600 })
  writeSettings(settings)
  return status()
}

function clearKey() {
  fs.rmSync(secretPath(), { force: true })
  const settings = readSettings()
  settings.provider = null
  settings.model = ''
  writeSettings(settings)
  return status()
}

function rememberSaveDirectory(directory) {
  const settings = readSettings()
  settings.saveDirectory = directory
  writeSettings(settings)
}

/**
 * Environment for the local engine. The keychain key wins.
 * Inherited API keys are removed so a machine-wide env file cannot leak in.
 */
function childEnv(base) {
  const env = { ...base }
  for (const name of [
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'AI_GATEWAY_API_KEY',
    'BRAND_KIT_LLM_MODEL',
    'BRAND_KIT_LLM_BASE_URL',
    'BRAND_KIT_LLM_POLISH',
  ]) {
    delete env[name]
  }
  const settings = readSettings()
  const apiKey = readSecret()
  if (!apiKey || !settings.provider) return env
  if (settings.provider === 'anthropic') env.ANTHROPIC_API_KEY = apiKey
  else env.OPENAI_API_KEY = apiKey
  if (settings.model) env.BRAND_KIT_LLM_MODEL = settings.model
  return env
}

module.exports = {
  status,
  saveKey,
  clearKey,
  readSettings,
  rememberSaveDirectory,
  childEnv,
}
