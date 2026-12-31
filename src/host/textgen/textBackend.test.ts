import { describe, expect, it } from 'vitest'
import type { Backend } from '../imagegen/types'
import { resolveSavedTextBackend } from './textBackend'

function backend(overrides: Partial<Backend>): Backend {
  const now = new Date().toISOString()
  return {
    id: 'b1',
    name: 'fixture',
    kind: 'llm-text',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('resolveSavedTextBackend', () => {
  it('resolves a direct llm-text backend with model override and host key', () => {
    const target = resolveSavedTextBackend(backend({
      text: { baseUrl: 'https://api.example.com/v1/', apiKey: 'fixture-key', model: 'default-model', models: ['alt'] },
    }), { model: 'alt', desktop: true })
    expect(target).toEqual({
      mode: 'direct',
      source: 'llm-text',
      backendId: 'b1',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'fixture-key',
      model: 'alt',
      supportsImages: true,
      provider: 'b1',
    })
  })

  it('rejects provider-only text backends in standalone mode', () => {
    const target = resolveSavedTextBackend(backend({
      text: { provider: 'harness-route', model: 'm' },
    }), { desktop: true })
    expect(target.mode).toBe('invalid')
    if (target.mode === 'invalid') expect(target.code).toBe('text_backend_unavailable')
  })

  it('maps provider-only text backends to explicit Harness route in plugin mode', () => {
    const target = resolveSavedTextBackend(backend({
      text: { provider: 'harness-route', model: 'm' },
    }), { desktop: false })
    expect(target).toMatchObject({ mode: 'harness', provider: 'harness-route', model: 'm', backendId: 'b1' })
  })

  it('rejects invalid or credentialed base URLs', () => {
    const target = resolveSavedTextBackend(backend({
      text: { baseUrl: 'https://user:pass@api.example.com/v1', model: 'm' },
    }), { desktop: true })
    expect(target.mode).toBe('invalid')
    if (target.mode === 'invalid') expect(target.code).toBe('invalid_base_url')
  })

  it('requires a model name for direct backends', () => {
    const target = resolveSavedTextBackend(backend({
      text: { baseUrl: 'http://127.0.0.1:9999/v1', model: '' },
    }), { desktop: true })
    expect(target.mode).toBe('invalid')
    if (target.mode === 'invalid') expect(target.code).toBe('text_model_missing')
  })

  it('resolves Muse chat only when chat capability is enabled', () => {
    const muse = (chat: boolean) => backend({
      id: 'muse-1',
      kind: 'muse2api',
      muse: {
        baseUrl: 'http://127.0.0.1:18610',
        apiKey: 'fixture-muse-key',
        chatModel: 'muse-chat',
        capabilities: { chat, image: true, video: true },
        concurrency: 1,
        requestTimeoutMs: 30_000,
        imageDeadlineMs: 600_000,
        videoDeadlineMs: 1_200_000,
      },
    })
    const disabled = resolveSavedTextBackend(muse(false), { desktop: true })
    expect(disabled.mode).toBe('invalid')
    if (disabled.mode === 'invalid') expect(disabled.code).toBe('muse_chat_disabled')
    const enabled = resolveSavedTextBackend(muse(true), { desktop: true })
    expect(enabled).toMatchObject({
      mode: 'direct',
      source: 'muse2api',
      baseUrl: 'http://127.0.0.1:18610/v1',
      model: 'muse-chat',
      supportsImages: false,
    })
  })

  it('rejects non-text backend kinds', () => {
    const target = resolveSavedTextBackend(backend({ kind: 'tts', tts: { protocol: 'openai', baseUrl: 'http://127.0.0.1:8000', model: 'tts' } }), { desktop: true })
    expect(target.mode).toBe('invalid')
  })
})
