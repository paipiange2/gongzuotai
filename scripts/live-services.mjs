#!/usr/bin/env node
/**
 * 授权外部服务实测脚本（opt-in，不进入 pnpm test / CI 默认流程）。
 *
 * 默认用只读/低成本探测验证配置与连通性；只有同时传入 --full 且设置
 * PAIPIANGE_LIVE_BILLED=1 时才执行最小生成请求。脚本不自动重试、不打印
 * 密钥、不写入公众号草稿或群发，报告只包含脱敏的状态/计数/耗时。
 * 操作手册见 docs/standalone/EXTERNAL_LIVE_TEST.md。
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LIVE_ENV_FILE = '.env.live.local'
const MAX_JSON_BYTES = 2 * 1024 * 1024
const MAX_IMAGE_JSON_BYTES = 30 * 1024 * 1024
const MAX_AUDIO_BYTES = 20 * 1024 * 1024

export const SERVICE_DEFS = [
  {
    id: 'text',
    label: '文字模型（OpenAI 兼容）',
    required: ['PAIPIANGE_LIVE_TEXT_BASE_URL', 'PAIPIANGE_LIVE_TEXT_MODEL'],
    optional: ['PAIPIANGE_LIVE_TEXT_API_KEY'],
    probe: 'GET /models（不生成）',
    full: 'POST /chat/completions，max_tokens=8',
    billable: true,
  },
  {
    id: 'image',
    label: '图片模型（OpenAI 兼容）',
    required: ['PAIPIANGE_LIVE_IMAGE_BASE_URL', 'PAIPIANGE_LIVE_IMAGE_MODEL'],
    optional: ['PAIPIANGE_LIVE_IMAGE_API_KEY', 'PAIPIANGE_LIVE_IMAGE_SIZE'],
    probe: 'GET /models（不生成）',
    full: 'POST /images/generations，n=1、response_format=b64_json',
    billable: true,
  },
  {
    id: 'tts',
    label: '自定义 TTS',
    required: ['PAIPIANGE_LIVE_TTS_BASE_URL'],
    optional: [
      'PAIPIANGE_LIVE_TTS_API_KEY',
      'PAIPIANGE_LIVE_TTS_MODEL',
      'PAIPIANGE_LIVE_TTS_VOICE',
      'PAIPIANGE_LIVE_TTS_VOICES_URL',
      'PAIPIANGE_LIVE_TTS_PROTOCOL',
      'PAIPIANGE_LIVE_TTS_BODY_TEMPLATE',
    ],
    probe: 'GET voices URL 或 base URL（不合成）',
    full: 'POST 最小合成请求，检查非空音频响应',
    billable: true,
  },
  {
    id: 'comfyui',
    label: 'ComfyUI',
    required: ['PAIPIANGE_LIVE_COMFYUI_SERVER'],
    optional: [],
    probe: 'GET /system_stats',
    full: '同 probe（不提交 GPU 工作流）',
    billable: false,
  },
  {
    id: 'storydiffusion',
    label: 'StoryDiffusion Worker',
    required: ['PAIPIANGE_LIVE_STORYDIFFUSION_ENDPOINT'],
    optional: ['PAIPIANGE_LIVE_STORYDIFFUSION_TOKEN'],
    probe: 'GET /health',
    full: '同 probe（不提交漫画任务）',
    billable: false,
  },
  {
    id: 'muse',
    label: 'Muse2API',
    required: ['PAIPIANGE_LIVE_MUSE_BASE_URL'],
    optional: [
      'PAIPIANGE_LIVE_MUSE_API_KEY',
      'PAIPIANGE_LIVE_MUSE_IMAGE_MODEL',
      'PAIPIANGE_LIVE_MUSE_POLL_MS',
      'PAIPIANGE_LIVE_MUSE_POLL_SECONDS',
    ],
    probe: 'GET /models（不计费）',
    full: 'GET /models；若设置 MUSE_IMAGE_MODEL 则提交最小图片任务并轮询',
    billable: true,
  },
  {
    id: 'redfox',
    label: 'RedFox',
    required: ['PAIPIANGE_LIVE_REDFOX_API_KEY'],
    optional: ['PAIPIANGE_LIVE_REDFOX_START_DATE', 'PAIPIANGE_LIVE_REDFOX_END_DATE'],
    probe: '跳过（官方接口均可能计费）',
    full: 'POST /story/api/hotKeyword/list 聚合热点一次',
    billable: true,
  },
  {
    id: 'wechat',
    label: '微信公众号',
    required: ['PAIPIANGE_LIVE_WECHAT_APP_ID', 'PAIPIANGE_LIVE_WECHAT_APP_SECRET'],
    optional: [],
    probe: 'GET /cgi-bin/token 校验凭据',
    full: '同 probe；不创建草稿、不发布、不群发',
    billable: false,
  },
]

export class LiveFailure extends Error {
  constructor(message) {
    super(message)
    this.name = 'LiveFailure'
  }
}

function envValue(env, name) {
  const value = env[name]
  return typeof value === 'string' ? value.trim() : ''
}

function collectSecrets(env) {
  const secrets = new Set()
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith('PAIPIANGE_LIVE_')) continue
    if (!/(KEY|SECRET|TOKEN|PASSWORD|COOKIE)/i.test(key)) continue
    const text = String(value ?? '').trim()
    if (text.length >= 4) secrets.add(text)
  }
  return [...secrets].sort((a, b) => b.length - a.length)
}

export function sanitizeText(text, secrets = []) {
  let out = String(text ?? '')
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join('[REDACTED]')
  }
  return out
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{10,}\b/g, '[REDACTED]')
    .replace(/(access_token|api_key|apikey|secret|token)=([^&\s]+)/gi, '$1=[REDACTED]')
}

function isLoopbackHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost' || host === '::1' || host === '127.0.0.1' || host.startsWith('127.')
}

export function endpointBase(raw, label) {
  const text = String(raw ?? '').trim()
  if (!text) throw new LiveFailure(`${label} 未填写`)
  let url
  try {
    url = new URL(text)
  } catch {
    throw new LiveFailure(`${label} 地址格式无效`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new LiveFailure(`${label} 仅支持 http/https`)
  }
  if (url.username || url.password) throw new LiveFailure(`${label} 不能包含用户名或密码`)
  if (url.search || url.hash) throw new LiveFailure(`${label} 不能包含查询参数或锚点`)
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new LiveFailure(`${label} 远程地址必须使用 HTTPS（仅本机回环允许 HTTP）`)
  }
  return url.toString().replace(/\/+$/, '')
}

function normalizeMuseBase(raw) {
  const base = endpointBase(raw, 'Muse2API 地址')
  const url = new URL(base)
  let path = url.pathname.replace(/\/+$/, '')
  if (!path) path = '/v1'
  else if (!/\/v1$/i.test(path)) path = `${path}/v1`
  return `${url.protocol}//${url.host}${path}`
}

export function parseDotEnv(text) {
  const out = {}
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!match) continue
    const key = match[1]
    if (!key.startsWith('PAIPIANGE_LIVE_')) continue
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

export function loadEnvironment(rootDir = ROOT, baseEnv = process.env) {
  const env = { ...baseEnv }
  const filePath = join(rootDir, LIVE_ENV_FILE)
  if (!existsSync(filePath)) return { env, envFileLoaded: false }
  const fileEnv = parseDotEnv(readFileSync(filePath, 'utf8'))
  for (const [key, value] of Object.entries(fileEnv)) {
    if (env[key] === undefined || env[key] === '') env[key] = value
  }
  return { env, envFileLoaded: true }
}

async function fetchWithTimeout(fetcher, url, init, timeoutMs) {
  const timer = AbortSignal.timeout(timeoutMs)
  return fetcher(url, { ...init, signal: timer })
}

async function readTextLimited(response, maxBytes) {
  const length = Number(response.headers.get('content-length'))
  if (Number.isFinite(length) && length > maxBytes) throw new LiveFailure('响应体超过脚本读取上限')
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new LiveFailure('响应体超过脚本读取上限')
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function readJsonLimited(response, maxBytes = MAX_JSON_BYTES) {
  const text = await readTextLimited(response, maxBytes)
  try {
    return JSON.parse(text)
  } catch {
    throw new LiveFailure('响应不是有效 JSON')
  }
}

async function readBufferLimited(response, maxBytes) {
  const length = Number(response.headers.get('content-length'))
  if (Number.isFinite(length) && length > maxBytes) throw new LiveFailure('响应体超过脚本读取上限')
  const reader = response.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new LiveFailure('响应体超过脚本读取上限')
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks)
}

function modelIds(body) {
  const raw = Array.isArray(body) ? body
    : Array.isArray(body?.data) ? body.data
      : Array.isArray(body?.models) ? body.models
        : []
  return raw
    .map((item) => (typeof item === 'string' ? item : String(item?.id ?? item?.name ?? '').trim()))
    .filter(Boolean)
}

function imageMime(buf) {
  if (!buf || buf.length < 12) return null
  if (buf.length >= 16 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.toString('ascii', 12, 16) === 'IHDR') return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 16 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

function audioMime(buf, contentType) {
  if (!buf || buf.length < 12) return null
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav'
  if (buf.toString('ascii', 0, 4) === 'OggS') return 'audio/ogg'
  if (buf.toString('ascii', 0, 4) === 'fLaC') return 'audio/flac'
  if (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg'
  const ct = String(contentType ?? '').split(';')[0].trim().toLowerCase()
  return ct.startsWith('audio/') ? ct : null
}

function authHeaders(apiKey, extra = {}) {
  return {
    accept: 'application/json',
    ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    ...extra,
  }
}

function statusError(status, label) {
  if (status === 401 || status === 403) return new LiveFailure(`${label} 认证失败（HTTP ${status}）`)
  return new LiveFailure(`${label} 返回 HTTP ${status}`)
}

function redfoxCodeName(code) {
  if ([401, 3103, 3105].includes(code)) return 'AUTH'
  if (code === 403) return 'FORBIDDEN'
  if ([3201, 3202].includes(code)) return 'INSUFFICIENT_BALANCE'
  if ([429, 4004].includes(code)) return 'RATE_LIMIT'
  if ([400, 1001, 1002, 1003].includes(code)) return 'BAD_REQUEST'
  return 'UPSTREAM'
}

function serviceContext(env, options) {
  const fetcher = options.fetcher ?? fetch
  const bases = {
    redfox: options.bases?.redfox ?? 'https://redfox.hk',
    wechat: options.bases?.wechat ?? 'https://api.weixin.qq.com',
  }
  return {
    env,
    fetcher,
    bases,
    secrets: collectSecrets(env),
    full: options.mode === 'full',
    sleep: options.sleep ?? ((ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))),
  }
}

async function probeText(ctx) {
  const base = endpointBase(envValue(ctx.env, 'PAIPIANGE_LIVE_TEXT_BASE_URL'), '文字 API 地址')
  const apiKey = envValue(ctx.env, 'PAIPIANGE_LIVE_TEXT_API_KEY')
  const model = envValue(ctx.env, 'PAIPIANGE_LIVE_TEXT_MODEL')
  if (ctx.full) {
    const response = await fetchWithTimeout(ctx.fetcher, `${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders(apiKey) },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: '仅回复：OK' }],
        max_tokens: 8,
        stream: false,
      }),
    }, 60_000)
    if (!response.ok) throw statusError(response.status, '文字 API')
    const body = await readJsonLimited(response)
    const content = body?.choices?.[0]?.message?.content ?? body?.choices?.[0]?.text
    if (typeof content !== 'string' || !content.trim()) throw new LiveFailure('文字 API 最小对话未返回非空内容')
    const promptTokens = Number(body?.usage?.prompt_tokens)
    const completionTokens = Number(body?.usage?.completion_tokens)
    return {
      status: 'pass',
      billable: true,
      detail: `最小对话完成（返回非空内容${Number.isFinite(completionTokens) ? `，completion_tokens=${completionTokens}` : ''}）`,
      checks: {
        generated: true,
        ...(Number.isFinite(promptTokens) ? { promptTokens } : {}),
        ...(Number.isFinite(completionTokens) ? { completionTokens } : {}),
      },
    }
  }
  const response = await fetchWithTimeout(ctx.fetcher, `${base}/models`, {
    headers: authHeaders(apiKey),
  }, 12_000)
  if (response.status === 401 || response.status === 403) throw statusError(response.status, '文字 API')
  if (response.status === 404 || response.status === 405) {
    return {
      status: 'warn',
      billable: false,
      detail: `端点可达（HTTP ${response.status}），但 /models 不可用；请用 --full 执行最小对话验证`,
    }
  }
  if (!response.ok) throw statusError(response.status, '文字 API')
  const ids = modelIds(await readJsonLimited(response))
  if (ids.length > 0 && model && !ids.includes(model)) {
    throw new LiveFailure(`文字 API /models 未列出配置的模型（共 ${ids.length} 个）`)
  }
  return {
    status: 'pass',
    billable: false,
    detail: `文字 API 可达，/models 返回 ${ids.length} 个模型${ids.includes(model) ? '，包含配置模型' : ''}`,
    checks: { models: ids.length, modelListed: ids.includes(model) },
  }
}

async function probeImage(ctx) {
  const base = endpointBase(envValue(ctx.env, 'PAIPIANGE_LIVE_IMAGE_BASE_URL'), '图片 API 地址')
  const apiKey = envValue(ctx.env, 'PAIPIANGE_LIVE_IMAGE_API_KEY')
  const model = envValue(ctx.env, 'PAIPIANGE_LIVE_IMAGE_MODEL')
  if (ctx.full) {
    const size = envValue(ctx.env, 'PAIPIANGE_LIVE_IMAGE_SIZE') || '512x512'
    const response = await fetchWithTimeout(ctx.fetcher, `${base}/images/generations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders(apiKey) },
      body: JSON.stringify({
        model,
        prompt: 'A single solid warm brown square on white background, synthetic test image.',
        n: 1,
        size,
        response_format: 'b64_json',
      }),
    }, 120_000)
    if (!response.ok) throw statusError(response.status, '图片 API')
    const body = await readJsonLimited(response, MAX_IMAGE_JSON_BYTES)
    const b64 = body?.data?.[0]?.b64_json
    if (typeof b64 !== 'string' || !b64) throw new LiveFailure('图片 API 未返回 b64_json 图片数据')
    if (b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw new LiveFailure('图片 API 返回的 base64 无效')
    const data = Buffer.from(b64, 'base64')
    if (data.byteLength > MAX_AUDIO_BYTES) throw new LiveFailure('图片 API 返回图片超过 20MB')
    const mime = imageMime(data)
    if (!mime) throw new LiveFailure('图片 API 返回的文件签名不是 PNG/JPEG/WebP')
    return {
      status: 'pass',
      billable: true,
      detail: `最小图片生成完成（${data.byteLength} 字节，${mime}）`,
      checks: { bytes: data.byteLength, mime },
    }
  }
  const response = await fetchWithTimeout(ctx.fetcher, `${base}/models`, {
    headers: authHeaders(apiKey),
  }, 12_000)
  if (response.status === 401 || response.status === 403) throw statusError(response.status, '图片 API')
  if (response.status === 404 || response.status === 405) {
    return {
      status: 'warn',
      billable: false,
      detail: `端点可达（HTTP ${response.status}），但 /models 不可用；请用 --full 执行最小生成验证`,
    }
  }
  if (!response.ok) throw statusError(response.status, '图片 API')
  const ids = modelIds(await readJsonLimited(response))
  if (ids.length > 0 && model && !ids.includes(model)) {
    throw new LiveFailure(`图片 API /models 未列出配置的模型（共 ${ids.length} 个）`)
  }
  return {
    status: 'pass',
    billable: false,
    detail: `图片 API 可达，/models 返回 ${ids.length} 个模型${ids.includes(model) ? '，包含配置模型' : ''}`,
    checks: { models: ids.length, modelListed: ids.includes(model) },
  }
}

async function probeTts(ctx) {
  const base = endpointBase(envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_BASE_URL'), 'TTS 地址')
  const apiKey = envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_API_KEY')
  const model = envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_MODEL')
  const voice = envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_VOICE') || (envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_PROTOCOL').toLowerCase() === 'custom' ? 'default' : 'alloy')
  const voicesUrl = envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_VOICES_URL')
  const protocol = (envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_PROTOCOL') || 'openai').toLowerCase()
  if (ctx.full) {
    if (protocol !== 'openai' && protocol !== 'custom') throw new LiveFailure('TTS_PROTOCOL 仅支持 openai 或 custom')
    const url = protocol === 'openai'
      ? (/\/audio\/speech\/?$/i.test(base) ? base : `${base}/audio/speech`)
      : base
    const body = protocol === 'openai'
      ? JSON.stringify({ model: model || 'tts-1', input: '测试。', voice, speed: 1, response_format: 'mp3' })
      : (envValue(ctx.env, 'PAIPIANGE_LIVE_TTS_BODY_TEMPLATE') || '{"text":"{{text}}","voice_id":"{{voice}}"}')
        .replaceAll('{{text}}', '测试。')
        .replaceAll('{{voice}}', voice)
        .replaceAll('{{model}}', model)
    const response = await fetchWithTimeout(ctx.fetcher, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
      body,
    }, 120_000)
    if (!response.ok) throw statusError(response.status, 'TTS')
    const contentType = response.headers.get('content-type') || ''
    if (/json|text\//i.test(contentType)) throw new LiveFailure('TTS 返回了 JSON/文本而非音频')
    const data = await readBufferLimited(response, MAX_AUDIO_BYTES)
    if (data.byteLength < 64) throw new LiveFailure('TTS 返回音频为空或过短')
    const mime = audioMime(data, contentType)
    if (!mime) throw new LiveFailure('TTS 返回内容不是可识别的音频签名')
    return {
      status: 'pass',
      billable: true,
      detail: `最小 TTS 合成完成（${data.byteLength} 字节，${mime}）`,
      checks: { bytes: data.byteLength, mime },
    }
  }
  const guarded = endpointBase(voicesUrl || base, 'TTS 探测地址')
  const response = await fetchWithTimeout(ctx.fetcher, guarded, {
    headers: authHeaders(apiKey),
  }, 12_000)
  if (response.status === 401 || response.status === 403) throw statusError(response.status, 'TTS')
  if (voicesUrl && response.ok) {
    const body = await readJsonLimited(response).catch(() => null)
    const list = Array.isArray(body) ? body
      : Array.isArray(body?.voices) ? body.voices
        : Array.isArray(body?.data) ? body.data
          : []
    return {
      status: 'pass',
      billable: false,
      detail: `TTS 音色列表可读，发现 ${list.length} 个条目`,
      checks: { voices: list.length },
    }
  }
  if (response.ok || response.status === 404 || response.status === 405) {
    return {
      status: 'pass',
      billable: false,
      detail: `TTS 服务可达（HTTP ${response.status}）`,
    }
  }
  throw statusError(response.status, 'TTS')
}

async function probeComfyUi(ctx) {
  const base = endpointBase(envValue(ctx.env, 'PAIPIANGE_LIVE_COMFYUI_SERVER'), 'ComfyUI 地址')
  const response = await fetchWithTimeout(ctx.fetcher, `${base}/system_stats`, {
    headers: { accept: 'application/json' },
  }, 8_000)
  if (!response.ok) throw statusError(response.status, 'ComfyUI')
  const body = await readJsonLimited(response)
  if (!body || body.system === undefined) throw new LiveFailure('ComfyUI /system_stats 响应格式异常')
  return {
    status: 'pass',
    billable: false,
    detail: 'ComfyUI 连接正常（/system_stats 可读）',
    checks: { systemStats: true },
  }
}

async function probeStoryDiffusion(ctx) {
  const base = endpointBase(envValue(ctx.env, 'PAIPIANGE_LIVE_STORYDIFFUSION_ENDPOINT'), 'StoryDiffusion 地址')
  const token = envValue(ctx.env, 'PAIPIANGE_LIVE_STORYDIFFUSION_TOKEN')
  const response = await fetchWithTimeout(ctx.fetcher, `${base}/health`, {
    headers: authHeaders(token),
  }, 6_000)
  if (response.status === 401 || response.status === 403) throw new LiveFailure('StoryDiffusion Token 鉴权失败')
  if (!response.ok) throw statusError(response.status, 'StoryDiffusion')
  const body = await readJsonLimited(response)
  if (!body || body.ok !== true) throw new LiveFailure('StoryDiffusion /health 返回 ok=false')
  const ready = body.ready === true
  const modelReady = body.modelReady !== false
  if (!ready || !modelReady) {
    return {
      status: 'warn',
      billable: false,
      detail: `StoryDiffusion Worker 可达但未就绪（ready=${ready}, modelReady=${modelReady}）`,
      checks: { ready, modelReady },
    }
  }
  return {
    status: 'pass',
    billable: false,
    detail: 'StoryDiffusion Worker 健康且就绪',
    checks: { ready: true, modelReady: true },
  }
}

function museTaskRecord(body) {
  return body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body
}

function museTaskId(body) {
  const record = museTaskRecord(body)
  const id = record?.id ?? record?.task_id ?? body?.id ?? body?.task_id
  return typeof id === 'string' || typeof id === 'number' ? String(id).trim() : ''
}

async function probeMuse(ctx) {
  const base = normalizeMuseBase(envValue(ctx.env, 'PAIPIANGE_LIVE_MUSE_BASE_URL'))
  const apiKey = envValue(ctx.env, 'PAIPIANGE_LIVE_MUSE_API_KEY')
  const response = await fetchWithTimeout(ctx.fetcher, `${base}/models`, {
    headers: authHeaders(apiKey),
  }, 12_000)
  if (response.status === 401 || response.status === 403) throw statusError(response.status, 'Muse2API')
  if (!response.ok) throw statusError(response.status, 'Muse2API')
  const ids = modelIds(await readJsonLimited(response))
  if (!ctx.full) {
    return {
      status: 'pass',
      billable: false,
      detail: `Muse2API 可达，/models 返回 ${ids.length} 个模型`,
      checks: { models: ids.length, modelListed: false },
    }
  }
  const imageModel = envValue(ctx.env, 'PAIPIANGE_LIVE_MUSE_IMAGE_MODEL')
  if (!imageModel) {
    return {
      status: 'pass',
      billable: false,
      detail: `Muse2API 可达（${ids.length} 个模型）；未设置 MUSE_IMAGE_MODEL，跳过付费图片任务`,
      checks: { models: ids.length, paidImageSkipped: true },
    }
  }
  const submitRes = await fetchWithTimeout(ctx.fetcher, `${base}/images/tasks`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...authHeaders(apiKey),
      'Idempotency-Key': `live-${randomUUID()}`,
    },
    body: JSON.stringify({ model: imageModel, prompt: 'Synthetic live test: warm brown square', size: '512x512', response_format: 'b64_json' }),
  }, 30_000)
  if (submitRes.status === 401 || submitRes.status === 403) throw new LiveFailure('Muse2API 认证失败（HTTP ' + submitRes.status + '）')
  if (submitRes.status !== 200 && submitRes.status !== 201 && submitRes.status !== 202) {
    throw new LiveFailure(`Muse2API 图片任务提交返回 HTTP ${submitRes.status}`)
  }
  const submitted = await readJsonLimited(submitRes)
  const taskId = museTaskId(submitted)
  if (!taskId) throw new LiveFailure('Muse2API 图片任务响应缺少任务 id')
  const pollMs = Math.max(500, Math.min(Number(envValue(ctx.env, 'PAIPIANGE_LIVE_MUSE_POLL_MS')) || 5_000, 60_000))
  const pollSeconds = Math.max(5, Math.min(Number(envValue(ctx.env, 'PAIPIANGE_LIVE_MUSE_POLL_SECONDS')) || 120, 900))
  const deadline = Date.now() + pollSeconds * 1000
  let lastStatus = 'unknown'
  while (Date.now() < deadline) {
    const pollRes = await fetchWithTimeout(ctx.fetcher, `${base}/images/tasks/${encodeURIComponent(taskId)}`, {
      headers: authHeaders(apiKey),
    }, 30_000)
    if (pollRes.status === 401 || pollRes.status === 403) throw new LiveFailure('Muse2API 认证失败（HTTP ' + pollRes.status + '）')
    if (!pollRes.ok) throw statusError(pollRes.status, 'Muse2API 任务查询')
    const body = await readJsonLimited(pollRes)
    lastStatus = String(museTaskRecord(body)?.status ?? body?.status ?? '').trim().toLowerCase()
    if (['success', 'succeeded', 'completed', 'done'].includes(lastStatus)) {
      return {
        status: 'pass',
        billable: true,
        detail: `Muse2API 最小图片任务完成（${imageModel}）`,
        checks: { models: ids.length, imageTask: 'success' },
      }
    }
    if (['failed', 'error', 'cancelled'].includes(lastStatus)) {
      throw new LiveFailure(`Muse2API 图片任务失败（状态 ${lastStatus}）`)
    }
    if (!['queued', 'processing', 'running', 'in_progress'].includes(lastStatus)) {
      throw new LiveFailure(`Muse2API 返回未知任务状态（${lastStatus || 'empty'}）`)
    }
    await ctx.sleep(pollMs)
  }
  throw new LiveFailure(`等待 Muse2API 图片任务超时（最后状态 ${lastStatus || 'empty'}）`)
}

async function probeRedfox(ctx) {
  const apiKey = envValue(ctx.env, 'PAIPIANGE_LIVE_REDFOX_API_KEY')
  if (!ctx.full) {
    return {
      status: 'skip',
      billable: false,
      requiresBilledConsent: true,
      detail: 'RedFox 官方端点可能计费，探测模式不发起请求；需 --full 且 PAIPIANGE_LIVE_BILLED=1',
    }
  }
  const base = endpointBase(ctx.bases.redfox, 'RedFox 基址')
  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const startDate = envValue(ctx.env, 'PAIPIANGE_LIVE_REDFOX_START_DATE') || `${day} 00:00:00`
  const endDate = envValue(ctx.env, 'PAIPIANGE_LIVE_REDFOX_END_DATE') || `${day} 23:59:59`
  const response = await fetchWithTimeout(ctx.fetcher, `${base}/story/api/hotKeyword/list`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      REDFOX_API_KEY: apiKey,
    },
    body: JSON.stringify({ startDate, endDate }),
    redirect: 'error',
  }, 15_000)
  if (!response.ok) throw new LiveFailure(`RedFox 返回 HTTP ${response.status}`)
  const body = await readJsonLimited(response)
  if (!body || typeof body.code !== 'number') throw new LiveFailure('RedFox 响应结构异常（缺少 code）')
  if (body.code !== 2000) throw new LiveFailure(`RedFox 业务错误码 ${body.code}（${redfoxCodeName(body.code)}）`)
  if (!Array.isArray(body.data)) throw new LiveFailure('RedFox 响应 data 不是数组')
  return {
    status: 'pass',
    billable: true,
    detail: `RedFox 聚合热点请求成功（${body.data.length} 条，仅一次计费请求）`,
    checks: { rows: body.data.length, businessCode: 2000 },
  }
}

async function probeWechat(ctx) {
  const appId = envValue(ctx.env, 'PAIPIANGE_LIVE_WECHAT_APP_ID')
  const appSecret = envValue(ctx.env, 'PAIPIANGE_LIVE_WECHAT_APP_SECRET')
  const base = endpointBase(ctx.bases.wechat, '微信 API 基址')
  const url = new URL(`${base}/cgi-bin/token`)
  url.searchParams.set('grant_type', 'client_credential')
  url.searchParams.set('appid', appId)
  url.searchParams.set('secret', appSecret)
  const response = await fetchWithTimeout(ctx.fetcher, url, {
    headers: { accept: 'application/json' },
  }, 12_000)
  if (!response.ok) throw new LiveFailure(`微信 API 返回 HTTP ${response.status}`)
  const body = await readJsonLimited(response)
  if (body && typeof body.errcode === 'number' && body.errcode !== 0) {
    throw new LiveFailure(`微信授权失败（errcode=${body.errcode}）`)
  }
  if (!body || typeof body.access_token !== 'string' || !body.access_token) {
    throw new LiveFailure('微信 API 未返回 access_token')
  }
  const expiresIn = Number(body.expires_in)
  return {
    status: 'pass',
    billable: false,
    detail: `微信公众号凭据有效（token 获取成功${Number.isFinite(expiresIn) ? `，有效期 ${expiresIn}s` : ''}）；脚本未创建草稿或发布`,
    checks: { tokenObtained: true, ...(Number.isFinite(expiresIn) ? { expiresIn } : {}), wroteDraft: false, published: false },
  }
}

const RUNNERS = {
  text: probeText,
  image: probeImage,
  tts: probeTts,
  comfyui: probeComfyUi,
  storydiffusion: probeStoryDiffusion,
  muse: probeMuse,
  redfox: probeRedfox,
  wechat: probeWechat,
}

function missingRequired(def, env) {
  return def.required.filter((name) => !envValue(env, name))
}

function friendlyError(cause, label, secrets) {
  if (cause instanceof LiveFailure) return sanitizeText(cause.message, secrets)
  if (cause?.name === 'TimeoutError' || cause?.name === 'AbortError') return `请求超时（${label}）`
  if (cause instanceof SyntaxError) return `响应解析失败（${label}）`
  if (cause instanceof TypeError && /fetch failed/i.test(cause.message ?? '')) return `网络连接失败（${label}）`
  return sanitizeText(`请求失败（${label}）：${cause?.message ?? '未知错误'}`, secrets)
}

export function selectServices(ids) {
  const allIds = SERVICE_DEFS.map((def) => def.id)
  if (!ids || ids.length === 0) return allIds
  const unknown = ids.filter((id) => !allIds.includes(id))
  if (unknown.length > 0) throw new Error(`未知 service：${unknown.join(', ')}；请使用 --list 查看`)
  return [...new Set(ids)]
}

export async function runLiveServices(env = process.env, options = {}) {
  const defs = SERVICE_DEFS.filter((def) => selectServices(options.services).includes(def.id))
  const ctx = serviceContext(env, options)
  const results = []
  for (const def of defs) {
    const startedAt = Date.now()
    const missing = missingRequired(def, env)
    if (missing.length > 0) {
      results.push({
        id: def.id,
        label: def.label,
        status: 'skip',
        billable: false,
        detail: `缺少配置：${missing.join('、')}`,
      })
      continue
    }
    try {
      const outcome = await RUNNERS[def.id](ctx)
      results.push({
        id: def.id,
        label: def.label,
        ...outcome,
        latencyMs: Date.now() - startedAt,
      })
    } catch (cause) {
      results.push({
        id: def.id,
        label: def.label,
        status: 'fail',
        billable: ctx.full && def.billable,
        detail: friendlyError(cause, def.label, ctx.secrets),
        latencyMs: Date.now() - startedAt,
      })
    }
  }
  return results
}

export function summarizeResults(results) {
  const summary = { pass: 0, fail: 0, warn: 0, skip: 0, billableCalls: 0 }
  for (const item of results) {
    if (item.status in summary) summary[item.status] += 1
    if (item.billable) summary.billableCalls += 1
  }
  return summary
}

export function parseArgs(argv) {
  const opts = { mode: 'probe', services: [], dryRun: false, list: false, help: false, report: null }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--') { continue }
    if (arg === '--list') { opts.list = true; continue }
    if (arg === '--dry-run') { opts.dryRun = true; continue }
    if (arg === '--help' || arg === '-h') { opts.help = true; continue }
    if (arg === '--full') { opts.mode = 'full'; continue }
    if (arg === '--service' || arg === '--only') {
      if (!argv[i + 1]) throw new Error('缺少 --service 参数值')
      opts.services.push(...argv[i + 1].split(',').filter(Boolean))
      i += 1
      continue
    }
    if (arg === '--report') {
      if (!argv[i + 1]) throw new Error('缺少 --report 参数值')
      opts.report = argv[i + 1]
      i += 1
      continue
    }
    throw new Error(`未知参数：${arg}`)
  }
  return opts
}

function printList() {
  console.log('可用 service：')
  for (const def of SERVICE_DEFS) {
    console.log(`  ${def.id.padEnd(15)} ${def.label}`)
    console.log(`    必需：${def.required.join(', ')}`)
    if (def.optional.length) console.log(`    可选：${def.optional.join(', ')}`)
    console.log(`    probe：${def.probe}`)
    console.log(`    full ：${def.full}${def.billable ? '（可能计费）' : ''}`)
  }
}

function printHelp() {
  console.log(`用法：node scripts/live-services.mjs [选项]

  --list                 列出服务、环境变量与探测/完整模式行为
  --dry-run              只显示已配置/缺失项，不发网络请求
  --service id[,id]      仅执行指定服务（text,image,tts,comfyui,storydiffusion,muse,redfox,wechat）
  --full                 执行最小生成/计费请求；必须同时设置 PAIPIANGE_LIVE_BILLED=1
  --report <path>        报告输出路径（默认 .artifacts/live/live-services-<时间>.json）
  --help                 显示本说明

配置从环境变量或仓库根目录 .env.live.local 读取（已被 .gitignore 忽略）。
不要提交密钥或生成的报告；详细操作见 docs/standalone/EXTERNAL_LIVE_TEST.md。`)
}

function planLine(env, def) {
  const missing = missingRequired(def, env)
  const configured = missing.length === 0 ? '已配置' : `未配置（缺 ${missing.join(', ')}）`
  return `  ${def.id.padEnd(15)} ${configured}`
}

async function main() {
  let opts
  try {
    opts = parseArgs(process.argv.slice(2))
  } catch (cause) {
    console.error(String(cause.message ?? cause))
    process.exit(2)
  }
  if (opts.help) { printHelp(); process.exit(0) }
  if (opts.list) { printList(); process.exit(0) }
  let selected
  try {
    selected = selectServices(opts.services)
  } catch (cause) {
    console.error(String(cause.message ?? cause))
    process.exit(2)
  }
  const { env, envFileLoaded } = loadEnvironment(ROOT)
  if (opts.mode === 'full' && envValue(env, 'PAIPIANGE_LIVE_BILLED') !== '1') {
    console.error('--full 会执行可能计费的最小请求；请显式设置 PAIPIANGE_LIVE_BILLED=1 后重试。')
    process.exit(2)
  }
  if (opts.dryRun) {
    console.log(`实测计划（${opts.mode}，未发起网络请求；.env.live.local=${envFileLoaded ? '已加载' : '不存在'}）：`)
    for (const def of SERVICE_DEFS.filter((item) => selected.includes(item.id))) {
      console.log(planLine(env, def))
      console.log(`    行为：${opts.mode === 'full' ? def.full : def.probe}${def.billable && opts.mode === 'full' ? '（计费请求）' : ''}`)
    }
    if (opts.mode === 'full') console.log('提示：仅对实际通过的条目计费；网络失败不自动重试。')
    process.exit(0)
  }
  const results = await runLiveServices(env, { mode: opts.mode, services: selected })
  const summary = summarizeResults(results)
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode: opts.mode,
    billedConsent: envValue(env, 'PAIPIANGE_LIVE_BILLED') === '1',
    envFileLoaded,
    summary,
    services: results.map((item) => ({
      ...item,
      detail: sanitizeText(item.detail, collectSecrets(env)),
    })),
  }
  console.log(`\n外部服务实测（${opts.mode}；${envFileLoaded ? '已加载 .env.live.local' : '未找到 .env.live.local'}）`)
  for (const item of report.services) {
    const icon = item.status === 'pass' ? 'PASS' : item.status === 'fail' ? 'FAIL' : item.status === 'warn' ? 'WARN' : 'SKIP'
    const latency = item.latencyMs !== undefined ? ` ${item.latencyMs}ms` : ''
    const bill = item.billable ? ' [计费请求]' : ''
    console.log(`  [${icon}] ${item.id.padEnd(15)} ${item.detail}${latency}${bill}`)
  }
  console.log(`\n汇总：pass=${summary.pass} fail=${summary.fail} warn=${summary.warn} skip=${summary.skip} billableCalls=${summary.billableCalls}`)
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const reportPath = opts.report
    ? resolve(ROOT, opts.report)
    : join(ROOT, '.artifacts', 'live', `live-services-${timestamp}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  console.log(`报告：${relative(ROOT, reportPath)}（仅含脱敏摘要，禁止提交到仓库）`)
  if (summary.fail > 0) process.exit(1)
}

const entry = process.argv[1] ? resolve(process.argv[1]) : ''
if (entry === fileURLToPath(import.meta.url)) {
  await main()
}
