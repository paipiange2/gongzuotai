import { describe, expect, it } from 'vitest'
import {
  LiveFailure,
  endpointBase,
  loadEnvironment,
  parseArgs,
  parseDotEnv,
  runLiveServices,
  summarizeResults,
} from './live-services.mjs'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function sampleEnv() {
  return {
    PAIPIANGE_LIVE_BILLED: '1',
    PAIPIANGE_LIVE_TEXT_BASE_URL: 'https://text.example.invalid/v1',
    PAIPIANGE_LIVE_TEXT_API_KEY: 'live-secret-text-key',
    PAIPIANGE_LIVE_TEXT_MODEL: 'text-model',
    PAIPIANGE_LIVE_IMAGE_BASE_URL: 'https://image.example.invalid',
    PAIPIANGE_LIVE_IMAGE_API_KEY: 'live-secret-image-key',
    PAIPIANGE_LIVE_IMAGE_MODEL: 'image-model',
    PAIPIANGE_LIVE_TTS_BASE_URL: 'https://tts.example.invalid',
    PAIPIANGE_LIVE_TTS_API_KEY: 'live-secret-tts-key',
    PAIPIANGE_LIVE_TTS_MODEL: 'tts-model',
    PAIPIANGE_LIVE_TTS_VOICE: 'alloy',
    PAIPIANGE_LIVE_COMFYUI_SERVER: 'http://127.0.0.1:18188',
    PAIPIANGE_LIVE_STORYDIFFUSION_ENDPOINT: 'http://127.0.0.1:18196',
    PAIPIANGE_LIVE_STORYDIFFUSION_TOKEN: 'live-secret-story-token',
    PAIPIANGE_LIVE_MUSE_BASE_URL: 'https://muse.example.invalid',
    PAIPIANGE_LIVE_MUSE_API_KEY: 'live-secret-muse-key',
    PAIPIANGE_LIVE_MUSE_IMAGE_MODEL: 'muse-image',
    PAIPIANGE_LIVE_MUSE_POLL_MS: '500',
    PAIPIANGE_LIVE_MUSE_POLL_SECONDS: '5',
    PAIPIANGE_LIVE_REDFOX_API_KEY: 'live-secret-redfox-key',
    PAIPIANGE_LIVE_WECHAT_APP_ID: 'wx-demo-app',
    PAIPIANGE_LIVE_WECHAT_APP_SECRET: 'live-secret-wechat-secret',
  }
}

const TEST_BASES = {
  redfox: 'https://redfox.example.invalid',
  wechat: 'https://wechat.example.invalid',
}

function pngBuffer() {
  const buf = Buffer.alloc(33)
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buf, 0)
  buf.write('IHDR', 12, 'ascii')
  return buf
}

function audioBuffer() {
  const buf = Buffer.alloc(128)
  buf.write('RIFF', 0, 'ascii')
  buf.write('WAVE', 8, 'ascii')
  return buf
}

function happyFetcher(calls) {
  return async (input, init = {}) => {
    const url = String(input)
    const method = init.method ?? 'GET'
    calls.push({ url, method, headers: init.headers, body: init.body })
    if (url === 'https://text.example.invalid/v1/models') {
      return jsonResponse({ data: [{ id: 'text-model' }, { id: 'text-other' }] })
    }
    if (url === 'https://text.example.invalid/v1/chat/completions') {
      return jsonResponse({ choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 5, completion_tokens: 1 } })
    }
    if (url === 'https://image.example.invalid/models') {
      return jsonResponse({ data: [{ id: 'image-model' }] })
    }
    if (url === 'https://image.example.invalid/images/generations') {
      return jsonResponse({ data: [{ b64_json: pngBuffer().toString('base64') }] })
    }
    if (url === 'https://tts.example.invalid/voices') {
      return jsonResponse({ voices: [{ id: 'alloy' }, { id: 'nova' }] })
    }
    if (url === 'https://tts.example.invalid/audio/speech') {
      return new Response(audioBuffer(), { status: 200, headers: { 'content-type': 'audio/wav' } })
    }
    if (url === 'http://127.0.0.1:18188/system_stats') {
      return jsonResponse({ system: { os: 'nt' } })
    }
    if (url === 'http://127.0.0.1:18196/health') {
      return jsonResponse({ ok: true, ready: true, modelReady: true, workerVersion: 'test' })
    }
    if (url === 'https://muse.example.invalid/v1/models') {
      return jsonResponse({ data: [{ id: 'muse-image' }] })
    }
    if (url === 'https://muse.example.invalid/v1/images/tasks' && method === 'POST') {
      return jsonResponse({ id: 'task-1' }, 202)
    }
    if (url === 'https://muse.example.invalid/v1/images/tasks/task-1') {
      return jsonResponse({ status: 'success', data: [{ url: 'https://muse.example.invalid/media/a.png' }] })
    }
    if (url === 'https://redfox.example.invalid/story/api/hotKeyword/list') {
      return jsonResponse({ code: 2000, data: [{ keyword: '测试热点' }] })
    }
    if (url.startsWith('https://wechat.example.invalid/cgi-bin/token')) {
      return jsonResponse({ access_token: 'token-value', expires_in: 7200 })
    }
    throw new Error(`unexpected request: ${method} ${url}`)
  }
}

function probeEnv() {
  const env = sampleEnv()
  env.PAIPIANGE_LIVE_TTS_VOICES_URL = 'https://tts.example.invalid/voices'
  env.PAIPIANGE_LIVE_MUSE_IMAGE_MODEL = ''
  return env
}

describe('live-services helpers', () => {
  it('解析 .env.live.local 时只接受 PAIPIANGE_LIVE_ 前缀并剥离引号', () => {
    const parsed = parseDotEnv([
      '# comment',
      'PAIPIANGE_LIVE_TEXT_API_KEY="quoted-secret"',
      "PAIPIANGE_LIVE_TEXT_MODEL='model-a'",
      'OTHER_KEY=ignored',
      'export PAIPIANGE_LIVE_BILLED=1',
    ].join('\n'))
    expect(parsed).toEqual({
      PAIPIANGE_LIVE_TEXT_API_KEY: 'quoted-secret',
      PAIPIANGE_LIVE_TEXT_MODEL: 'model-a',
      PAIPIANGE_LIVE_BILLED: '1',
    })
  })

  it('地址校验拒绝远程 HTTP、带凭据 URL 与查询参数', () => {
    expect(endpointBase('https://api.example.invalid/v1/', 'test')).toBe('https://api.example.invalid/v1')
    expect(endpointBase('http://127.0.0.1:8188', 'test')).toBe('http://127.0.0.1:8188')
    expect(() => endpointBase('http://api.example.invalid/v1', 'test')).toThrow(LiveFailure)
    expect(() => endpointBase('https://user:pass@api.example.invalid/v1', 'test')).toThrow(LiveFailure)
    expect(() => endpointBase('https://api.example.invalid/v1?key=1', 'test')).toThrow(LiveFailure)
  })

  it('解析参数与加载环境文件不覆盖已有环境变量', () => {
    const opts = parseArgs(['--full', '--service', 'text,image', '--report', 'out.json'])
    expect(opts).toMatchObject({ mode: 'full', services: ['text', 'image'], report: 'out.json' })
    expect(parseArgs(['--', '--list'])).toMatchObject({ list: true })
    expect(() => parseArgs(['--unknown'])).toThrow()
    const loaded = loadEnvironment(import.meta.dirname, { PAIPIANGE_LIVE_BILLED: '' })
    expect(typeof loaded.env).toBe('object')
  })

  it('缺少配置时跳过而不是伪造通过', async () => {
    const results = await runLiveServices({}, { mode: 'probe', services: ['text', 'wechat'], fetcher: happyFetcher([]) })
    expect(results.map((item) => item.status)).toEqual(['skip', 'skip'])
    expect(results[0].detail).toContain('PAIPIANGE_LIVE_TEXT_BASE_URL')
  })
})

describe('live-services probe mode', () => {
  it('只发起只读探测，不提交生成/计费请求', async () => {
    const calls = []
    const results = await runLiveServices(probeEnv(), {
      mode: 'probe',
      services: ['text', 'image', 'tts', 'comfyui', 'storydiffusion', 'muse', 'redfox', 'wechat'],
      fetcher: happyFetcher(calls),
      bases: TEST_BASES,
    })
    const byId = Object.fromEntries(results.map((item) => [item.id, item]))
    expect(byId.text).toMatchObject({ status: 'pass', billable: false })
    expect(byId.image).toMatchObject({ status: 'pass', billable: false })
    expect(byId.tts).toMatchObject({ status: 'pass', billable: false })
    expect(byId.comfyui).toMatchObject({ status: 'pass', billable: false })
    expect(byId.storydiffusion).toMatchObject({ status: 'pass', billable: false })
    expect(byId.muse).toMatchObject({ status: 'pass', billable: false })
    expect(byId.redfox).toMatchObject({ status: 'skip', billable: false, requiresBilledConsent: true })
    expect(byId.wechat).toMatchObject({ status: 'pass', billable: false })
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
    expect(calls.some((call) => call.url.endsWith('/chat/completions'))).toBe(false)
    expect(calls.some((call) => call.url.endsWith('/images/generations'))).toBe(false)
    expect(summarizeResults(results)).toMatchObject({ pass: 7, fail: 0, skip: 1, billableCalls: 0 })
    const reportText = JSON.stringify(results)
    for (const secret of [
      'live-secret-text-key',
      'live-secret-image-key',
      'live-secret-tts-key',
      'live-secret-story-token',
      'live-secret-muse-key',
      'live-secret-redfox-key',
      'live-secret-wechat-secret',
      'token-value',
    ]) {
      expect(reportText).not.toContain(secret)
    }
  })

  it('401/403 归类认证失败并脱敏错误文本', async () => {
    const fetch = async () => jsonResponse({ error: 'live-secret-text-key rejected' }, 401)
    const results = await runLiveServices(sampleEnv(), { mode: 'probe', services: ['text'], fetcher: fetch })
    expect(results[0].status).toBe('fail')
    expect(results[0].detail).toContain('认证失败')
    expect(JSON.stringify(results)).not.toContain('live-secret-text-key')
  })

  it('/models 未开放时返回 warn 而非伪造 pass', async () => {
    const fetch = async () => new Response('not found', { status: 404 })
    const results = await runLiveServices(sampleEnv(), { mode: 'probe', services: ['image'], fetcher: fetch })
    expect(results[0].status).toBe('warn')
  })
})

describe('live-services full mode', () => {
  it('显式计费模式下执行最小请求并校验返回内容', async () => {
    const calls = []
    const results = await runLiveServices(sampleEnv(), {
      mode: 'full',
      services: ['text', 'image', 'tts', 'comfyui', 'storydiffusion', 'muse', 'redfox', 'wechat'],
      fetcher: happyFetcher(calls),
      bases: TEST_BASES,
      sleep: async () => {},
    })
    const byId = Object.fromEntries(results.map((item) => [item.id, item]))
    expect(byId.text).toMatchObject({ status: 'pass', billable: true, checks: { promptTokens: 5, completionTokens: 1 } })
    expect(byId.image).toMatchObject({ status: 'pass', billable: true, checks: { mime: 'image/png', bytes: 33 } })
    expect(byId.tts).toMatchObject({ status: 'pass', billable: true, checks: { mime: 'audio/wav', bytes: 128 } })
    expect(byId.muse).toMatchObject({ status: 'pass', billable: true, checks: { imageTask: 'success' } })
    expect(byId.redfox).toMatchObject({ status: 'pass', billable: true, checks: { rows: 1, businessCode: 2000 } })
    expect(byId.wechat).toMatchObject({ status: 'pass', billable: false, checks: { tokenObtained: true, wroteDraft: false, published: false } })
    expect(summarizeResults(results)).toMatchObject({ pass: 8, fail: 0, billableCalls: 5 })
    const museSubmit = calls.find((call) => call.method === 'POST' && call.url.endsWith('/images/tasks'))
    expect(museSubmit).toBeTruthy()
    expect(JSON.parse(museSubmit.body)).toMatchObject({ model: 'muse-image', size: '512x512' })
    expect(museSubmit.headers['Idempotency-Key']).toMatch(/^live-/)
    const redfoxCall = calls.find((call) => call.url.includes('/story/api/hotKeyword/list'))
    expect(redfoxCall.headers.REDFOX_API_KEY).toBe('live-secret-redfox-key')
  })

  it('RedFox 业务错误与微信 errcode 按失败上报且不泄露密钥', async () => {
    const fetch = async (input) => {
      const url = String(input)
      if (url.includes('/story/api/hotKeyword/list')) return jsonResponse({ code: 3201, msg: '余额不足' })
      if (url.includes('/cgi-bin/token')) return jsonResponse({ errcode: 40013, errmsg: 'invalid appid' })
      return new Response('unexpected', { status: 500 })
    }
    const results = await runLiveServices(sampleEnv(), {
      mode: 'full',
      services: ['redfox', 'wechat'],
      fetcher: fetch,
      bases: TEST_BASES,
    })
    expect(results.map((item) => item.status)).toEqual(['fail', 'fail'])
    expect(results[0].detail).toContain('INSUFFICIENT_BALANCE')
    expect(results[1].detail).toContain('errcode=40013')
    const text = JSON.stringify(results)
    expect(text).not.toContain('live-secret-redfox-key')
    expect(text).not.toContain('live-secret-wechat-secret')
  })

  it('Muse 未配置图片模型时只读通过并说明跳过付费生成', async () => {
    const calls = []
    const env = sampleEnv()
    env.PAIPIANGE_LIVE_MUSE_IMAGE_MODEL = ''
    const results = await runLiveServices(env, { mode: 'full', services: ['muse'], fetcher: happyFetcher(calls) })
    expect(results[0]).toMatchObject({ status: 'pass', billable: false, checks: { paidImageSkipped: true } })
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })
})
