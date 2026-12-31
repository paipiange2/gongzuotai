import { describe, expect, it } from 'vitest'
import type { Backend } from './imagegen/types'
import { buildModelRegistry } from './modelRegistry'

function backend(overrides: Partial<Backend>): Backend {
  const now = new Date().toISOString()
  return { id: 'b1', name: 'fixture', kind: 'llm-text', createdAt: now, updatedAt: now, ...overrides }
}

describe('buildModelRegistry', () => {
  it('builds sanitized capabilities and model lists for every backend kind', async () => {
    const secret = 'fixture-secret-do-not-leak'
    const registry = await buildModelRegistry({
      desktop: true,
      providers: ['text-1'],
      backends: [
        backend({ id: 'text-1', name: '文字', kind: 'llm-text', text: { baseUrl: 'https://api.example.com/v1', apiKey: secret, model: 'm1', models: ['m2', 'm1'] } }),
        backend({ id: 'img-1', name: '图片', kind: 'llm-image', llm: { baseUrl: 'https://api.example.com/v1', apiKey: secret, model: 'img', hasApiKey: true } }),
        backend({ id: 'comfy-1', name: '本地生图', kind: 'comfyui', comfyui: { server: 'http://127.0.0.1:8188' } }),
        backend({ id: 'tts-1', name: '配音', kind: 'tts', tts: { protocol: 'openai', baseUrl: 'http://127.0.0.1:8000', model: 'vox', voices: ['paipian'] } }),
        backend({ id: 'muse-1', name: 'Muse', kind: 'muse2api', muse: {
          baseUrl: 'http://127.0.0.1:18610/v1', apiKey: secret, chatModel: 'chat', imageModel: 'image', videoModel: 'video',
          capabilities: { chat: true, image: true, video: true }, concurrency: 1, requestTimeoutMs: 30000, imageDeadlineMs: 600000, videoDeadlineMs: 1200000,
        } }),
      ],
    })
    expect(JSON.stringify(registry)).not.toContain(secret)
    expect(registry.providers).toEqual(['text-1', 'muse-1'])
    expect(registry.models['text-1']).toEqual(['m1', 'm2'])

    const byId = (id: string) => registry.entries.find((entry) => entry.id === id)!
    expect(byId('text-1')).toMatchObject({
      configured: true,
      source: 'direct',
      capabilities: { textChat: true, textStreaming: true, textVision: true, imageGeneration: false, videoGeneration: true, local: true },
    })
    expect(byId('img-1')).toMatchObject({
      configured: true,
      capabilities: { imageGeneration: true, imageReference: true },
    })
    expect(byId('img-1').referenceCapability?.supported).toBe(true)
    expect(byId('comfy-1')).toMatchObject({
      configured: true,
      source: 'local',
      capabilities: { imageGeneration: true, imageReference: true, videoGeneration: true, local: true },
    })
    expect(byId('tts-1')).toMatchObject({
      configured: true,
      capabilities: { tts: true, local: true },
    })
    expect(byId('muse-1')).toMatchObject({
      configured: true,
      source: 'remote',
      capabilities: { textChat: true, imageGeneration: true, imageReference: true, videoGeneration: true, remote: true, local: true },
    })
  })

  it('flags incomplete standalone text backends and excludes them from nothing silently', async () => {
    const registry = await buildModelRegistry({
      desktop: true,
      providers: ['provider-only'],
      backends: [
        backend({ id: 'provider-only', kind: 'llm-text', text: { provider: 'harness-route', model: 'm' } }),
      ],
    })
    const entry = registry.entries.find((item) => item.id === 'provider-only')
    expect(entry?.configured).toBe(false)
    expect(entry?.missing).toContain('直连地址')
  })

  it('adds Harness routes as capability entries without backend configuration', async () => {
    const registry = await buildModelRegistry({
      desktop: false,
      providers: ['harness-route'],
      listModels: async () => ['h1', 'h2'],
      backends: [],
    })
    expect(registry.providers).toEqual(['harness-route'])
    expect(registry.models['harness-route']).toEqual(['h1', 'h2'])
    expect(registry.entries).toEqual([
      expect.objectContaining({
        id: 'harness:harness-route',
        kind: 'harness',
        source: 'harness',
        configured: true,
        capabilities: expect.objectContaining({ textChat: true, textStreaming: true, videoGeneration: true }),
      }),
    ])
  })
})
