import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Backend } from '../imagegen/types'
import type { SettingsRepository } from '../storage/SettingsRepository'
import type { TaskRecord } from '../storage/taskRepository'
import type { LlmService } from '../textgen/types'
import { QueueTaskError, type GenerationQueue, type QueueExecutionContext, type QueueTaskHandler } from './GenerationQueue'
import { registerGenerationHandlers } from './generationHandlers'

function makeBackend(overrides: Partial<Backend>): Backend {
  const now = new Date().toISOString()
  return { id: 'text-1', name: 'fixture', kind: 'llm-text', createdAt: now, updatedAt: now, ...overrides }
}

function captureTextHandler(options: {
  backends: Backend[]
  llm?: LlmService
  localVideoOnly?: boolean
}): { handler: QueueTaskHandler; settings: SettingsRepository } {
  const handlers = new Map<string, QueueTaskHandler>()
  const queue = {
    register(kind: string, handler: QueueTaskHandler) {
      handlers.set(kind, handler)
      return this
    },
  } as unknown as GenerationQueue
  const settings = {
    listBackends: () => options.backends,
    listBackendsWithSecrets: () => options.backends,
    getTextGenConfig: () => ({ provider: 'deepseek-official', model: 'deepseek-chat' }),
  } as unknown as SettingsRepository
  registerGenerationHandlers(queue, {
    settings,
    assets: { getById: () => null } as never,
    buildImageGen: () => ({ generate: vi.fn(), generateByBackend: vi.fn() }) as never,
    llm: options.llm,
    localVideoOnly: options.localVideoOnly,
  })
  return { handler: handlers.get('text')!, settings }
}

function task(payload: Record<string, unknown>): TaskRecord {
  return { id: 'task-1', kind: 'text', queuePayload: payload, attempt: 1, retryCount: 0 } as unknown as TaskRecord
}

function context(signal = new AbortController().signal): QueueExecutionContext {
  return { signal, updateProgress: () => true }
}

function sseResponse(text: string): Response {
  const encoder = new TextEncoder()
  const body = [
    `data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}`,
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":1}}',
    'data: [DONE]',
  ].join('\n\n')
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(body))
      controller.close()
    },
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('queued text generation backend resolution', () => {
  it('calls the explicit direct backend model with host-side key and returns streamed text', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse('队列结果'))
    vi.stubGlobal('fetch', fetchMock)
    const { handler } = captureTextHandler({
      localVideoOnly: true,
      backends: [makeBackend({ text: { baseUrl: 'http://127.0.0.1:9999/v1', apiKey: 'fixture-key', model: 'default-m', models: ['alt-m'] } })],
    })
    const result = await handler(task({
      backendId: 'text-1',
      request: { topic: '虚构主题', studio: 'article', provider: '', model: 'alt-m' },
    }), context())
    expect(result.text).toBe('队列结果')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://127.0.0.1:9999/v1/chat/completions')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer fixture-key')
    expect(JSON.parse(String(init.body)).model).toBe('alt-m')
  })

  it('rejects explicit backends missing a direct URL in standalone without switching provider', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { handler } = captureTextHandler({
      localVideoOnly: true,
      backends: [makeBackend({ text: { provider: 'harness-route', model: 'm' } })],
    })
    await expect(handler(task({
      backendId: 'text-1',
      request: { topic: '虚构主题', studio: 'article', provider: '', model: 'm' },
    }), context())).rejects.toMatchObject({ code: 'text_backend_unavailable', retryable: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects Muse backends without chat capability in standalone', async () => {
    const { handler } = captureTextHandler({
      localVideoOnly: true,
      backends: [makeBackend({
        id: 'muse-1',
        kind: 'muse2api',
        muse: {
          baseUrl: 'http://127.0.0.1:18610/v1', apiKey: 'fixture-muse', chatModel: 'chat',
          capabilities: { chat: false, image: true, video: false }, concurrency: 1,
          requestTimeoutMs: 30000, imageDeadlineMs: 600000, videoDeadlineMs: 1200000,
        },
      })],
    })
    await expect(handler(task({
      backendId: 'muse-1',
      request: { topic: '虚构主题', studio: 'article', provider: '', model: '' },
    }), context())).rejects.toMatchObject({ code: 'muse_chat_disabled', retryable: false })
  })

  it('maps upstream 429 to a retryable rate_limit error with Retry-After delay', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('slow down', { status: 429, headers: { 'retry-after': '7' } })))
    const { handler } = captureTextHandler({
      localVideoOnly: true,
      backends: [makeBackend({ text: { baseUrl: 'http://127.0.0.1:9999/v1', model: 'm' } })],
    })
    const error = await handler(task({
      backendId: 'text-1',
      request: { topic: '虚构主题', studio: 'article', provider: '', model: 'm' },
    }), context()).catch((cause) => cause)
    expect(error).toBeInstanceOf(QueueTaskError)
    expect(error).toMatchObject({ code: 'rate_limit', retryable: true, retryAfterMs: 7000 })
  })

  it('maps upstream 401 to a non-retryable auth error without leaking credentials', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad key fixture-key', { status: 401 })))
    const { handler } = captureTextHandler({
      localVideoOnly: true,
      backends: [makeBackend({ text: { baseUrl: 'http://127.0.0.1:9999/v1', apiKey: 'fixture-key', model: 'm' } })],
    })
    const error = await handler(task({
      backendId: 'text-1',
      request: { topic: '虚构主题', studio: 'article', provider: '', model: 'm' },
    }), context()).catch((cause) => cause)
    expect(error).toBeInstanceOf(QueueTaskError)
    expect(error).toMatchObject({ code: 'auth', retryable: false })
    expect((error as Error).message).not.toContain('fixture-key')
  })

  it('keeps plugin provider-only backend routed to its explicit Harness provider', async () => {
    const prepareCall = vi.fn().mockResolvedValue({
      async *stream() {
        yield { type: 'text-delta', index: 0, text: '宿主结果' }
        yield { type: 'finish', reason: 'stop' }
      },
    })
    const llm: LlmService = {
      prepareCall,
      listProviders: () => [{ id: 'other-route' }, { id: 'harness-route' }],
    }
    const { handler } = captureTextHandler({
      localVideoOnly: false,
      llm,
      backends: [makeBackend({ text: { provider: 'harness-route', model: 'm' } })],
    })
    const result = await handler(task({
      backendId: 'text-1',
      request: { topic: '虚构主题', studio: 'article', provider: 'stale-route', model: '' },
    }), context())
    expect(result.text).toBe('宿主结果')
    expect(prepareCall.mock.calls[0][0]).toMatchObject({ provider: 'harness-route', model: 'm' })
  })
})
