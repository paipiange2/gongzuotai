import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Backend } from '../imagegen/types'
import type { SettingsRepository } from '../storage/SettingsRepository'
import type { TaskRecord } from '../storage/taskRepository'
import type { LlmService } from '../textgen/types'
import { QueueTaskError, type GenerationQueue, type QueueExecutionContext, type QueueTaskHandler } from './GenerationQueue'

const generateVideoMock = vi.hoisted(() => vi.fn())

vi.mock('../videogen/videoGenService', () => ({
  generateVideo: generateVideoMock,
}))

import { registerGenerationHandlers } from './generationHandlers'

function makeBackend(overrides: Partial<Backend>): Backend {
  const now = new Date().toISOString()
  return { id: 'text-1', name: 'fixture', kind: 'llm-text', createdAt: now, updatedAt: now, ...overrides }
}

function captureVideoHandler(options: { backends: Backend[]; localVideoOnly?: boolean }): QueueTaskHandler {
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
    getComfyUiConfig: () => undefined,
  } as unknown as SettingsRepository
  const assets = {
    getById: () => null,
    save: () => ({ id: 'asset-video-1' }),
  }
  const llm = { prepareCall: vi.fn() } as unknown as LlmService
  registerGenerationHandlers(queue, {
    settings,
    assets: assets as never,
    buildImageGen: () => ({ generate: vi.fn(), generateByBackend: vi.fn() }) as never,
    llm,
    localVideoOnly: options.localVideoOnly,
  })
  return handlers.get('video')!
}

function task(payload: Record<string, unknown>): TaskRecord {
  return { id: 'task-video-1', kind: 'video', queuePayload: payload, attempt: 1, retryCount: 0 } as unknown as TaskRecord
}

function context(signal = new AbortController().signal): QueueExecutionContext {
  return { signal, updateProgress: () => true }
}

beforeEach(() => {
  generateVideoMock.mockReset()
  generateVideoMock.mockResolvedValue({
    mp4: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112]),
    width: 320,
    height: 180,
    fps: 24,
    totalFrames: 24,
  })
})

describe('queued desktop video generation', () => {
  it('resolves the selected direct backend model and preserves user music in standalone', async () => {
    const handler = captureVideoHandler({
      localVideoOnly: true,
      backends: [makeBackend({ text: { baseUrl: 'http://127.0.0.1:9999/v1', apiKey: 'fixture-key', model: 'synthetic-video-model' } })],
    })
    const result = await handler(task({
      backendId: 'text-1',
      request: { topic: '虚构主题', music: true, model: '' },
    }), context())
    expect(generateVideoMock).toHaveBeenCalledTimes(1)
    const [llm, request, options] = generateVideoMock.mock.calls[0] as [unknown, Record<string, unknown>, { signal: AbortSignal }]
    expect(llm).toBeTruthy()
    expect(request).toMatchObject({ provider: 'text-1', model: 'synthetic-video-model', engine: 'llm', music: true })
    expect(options.signal).toBeInstanceOf(AbortSignal)
    expect(result).toMatchObject({ assetId: 'asset-video-1', width: 320, height: 180, fps: 24 })
  })

  it('rejects a missing direct backend instead of switching to the global default provider', async () => {
    const handler = captureVideoHandler({ localVideoOnly: true, backends: [] })
    await expect(handler(task({
      backendId: 'missing-backend',
      request: { topic: '虚构主题', music: true },
    }), context())).rejects.toMatchObject({ code: 'text_backend_unavailable', retryable: false })
    expect(generateVideoMock).not.toHaveBeenCalled()
  })

  it('rejects plugin-only backends in standalone video generation without switching provider', async () => {
    const handler = captureVideoHandler({
      localVideoOnly: true,
      backends: [makeBackend({ text: { provider: 'harness-route', model: 'synthetic-video-model' } })],
    })
    const error = await handler(task({
      backendId: 'text-1',
      request: { topic: '虚构主题', music: false },
    }), context()).catch((cause) => cause)
    expect(error).toBeInstanceOf(QueueTaskError)
    expect(error).toMatchObject({ code: 'text_backend_unavailable', retryable: false })
    expect(generateVideoMock).not.toHaveBeenCalled()
  })
})
