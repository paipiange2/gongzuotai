import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SettingsRepository } from '../storage/SettingsRepository'
import type { Backend } from '../imagegen/types'
import { createDesktopLlm } from './DesktopLlm'
import { ModelCallError } from './modelErrors'

function makeBackend(id: string, model: string, apiKey = 'fixture-secret'): Backend {
  const now = new Date().toISOString()
  return {
    id,
    name: `backend-${id}`,
    kind: 'llm-text',
    text: { baseUrl: 'http://127.0.0.1:9999/v1', apiKey, model, models: [model, 'alt-model'] },
    createdAt: now,
    updatedAt: now,
  }
}

function fakeSettings(backends: Backend[]): SettingsRepository {
  return { listBackendsWithSecrets: () => backends } as unknown as SettingsRepository
}

function sseResponse(lines: string[]): Response {
  const encoder = new TextEncoder()
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(lines.join('\n\n')))
      controller.close()
    },
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createDesktopLlm', () => {
  it('lists only configured direct backends and deduplicated models', async () => {
    const llm = createDesktopLlm(fakeSettings([
      makeBackend('b1', 'synthetic'),
      { ...makeBackend('b2', 'm2'), text: { provider: 'harness-route', model: 'm2' } },
    ]))
    expect(llm.listProviders().map((p) => p.id)).toEqual(['b1'])
    expect((await llm.listModels!('b1')).map((m) => m.id)).toEqual(['synthetic', 'alt-model'])
  })

  it('never switches to another backend when the requested provider is unknown', async () => {
    const llm = createDesktopLlm(fakeSettings([makeBackend('b1', 'synthetic')]))
    await expect(llm.prepareCall({ provider: 'missing', model: 'synthetic', messages: [] }))
      .rejects.toMatchObject({ name: 'ModelCallError', code: 'invalid_config', retryable: false })
  })

  it('streams deltas with host-side key and module fallback model', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([
      'data: {"choices":[{"delta":{"content":"片段一"}}]}',
      'data: {"choices":[{"delta":{"content":"片段二"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2}}',
      'data: [DONE]',
    ]))
    vi.stubGlobal('fetch', fetchMock)
    const llm = createDesktopLlm(fakeSettings([makeBackend('b1', 'default-model')]))
    const prepared = await llm.prepareCall({ provider: 'b1', model: '', messages: [{ role: 'user', content: 'hi' }] })
    const chunks = []
    for await (const chunk of prepared.stream()) chunks.push(chunk)
    expect(chunks.filter((c) => c.type === 'text-delta').map((c) => (c as { text: string }).text).join('')).toBe('片段一片段二')
    expect(chunks.some((c) => c.type === 'finish' && c.reason === 'stop')).toBe(true)
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(String(url)).toBe('http://127.0.0.1:9999/v1/chat/completions')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer fixture-secret')
    expect(JSON.parse(String(init.body)).model).toBe('default-model')
  })

  it('returns structured auth and rate-limit errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad key', { status: 401 })))
    const llm = createDesktopLlm(fakeSettings([makeBackend('b1', 'm')]))
    const authCall = await llm.prepareCall({ provider: 'b1', model: 'm', messages: [] })
    await expect(collect(authCall.stream())).rejects.toMatchObject({ code: 'auth', retryable: false })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('slow', { status: 429, headers: { 'retry-after': '3' } })))
    const rateCall = await llm.prepareCall({ provider: 'b1', model: 'm', messages: [] })
    await expect(collect(rateCall.stream())).rejects.toMatchObject({ code: 'rate_limit', retryable: true, retryAfterMs: 3000 })
  })

  it('reports cancellation as aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')))
    const llm = createDesktopLlm(fakeSettings([makeBackend('b1', 'm')]))
    const prepared = await llm.prepareCall({ provider: 'b1', model: 'm', messages: [], signal: controller.signal })
    await expect(collect(prepared.stream())).rejects.toMatchObject({ code: 'aborted', retryable: false })
  })
})

async function collect(stream: AsyncIterable<unknown>): Promise<void> {
  for await (const _chunk of stream) { /* drain */ }
  throw new ModelCallError('invalid_response', 'stream ended without error')
}
