import type { Backend } from '../imagegen/types'
import { normalizeMuseBaseUrl } from '../muse/types'

export type ResolvedTextBackend =
  | {
      mode: 'direct'
      source: 'llm-text' | 'muse2api'
      backendId: string
      baseUrl: string
      apiKey: string
      model: string
      supportsImages: boolean
      provider: string
    }
  | {
      mode: 'harness'
      source: 'llm-text'
      backendId: string
      provider: string
      model: string
    }
  | {
      mode: 'invalid'
      code: 'text_backend_unavailable' | 'muse_chat_disabled' | 'text_model_missing' | 'invalid_base_url'
      message: string
    }

function normalizeOpenAiBaseUrl(input: string): string | null {
  const raw = input.trim().replace(/\/+$/, '')
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return raw
  } catch {
    return null
  }
}

/**
 * Resolve one saved text-capable backend into the exact call target.
 * Never falls back to a different backend or provider.
 */
export function resolveSavedTextBackend(
  backend: Backend | null | undefined,
  options: { model?: string; desktop?: boolean } = {},
): ResolvedTextBackend {
  if (!backend) {
    return { mode: 'invalid', code: 'text_backend_unavailable', message: '所选文字后端不存在，请在设置中重新选择' }
  }
  const requestedModel = options.model?.trim() ?? ''
  if (backend.kind === 'llm-text' && backend.text) {
    const rawBaseUrl = backend.text.baseUrl?.trim() ?? ''
    if (rawBaseUrl) {
      const baseUrl = normalizeOpenAiBaseUrl(rawBaseUrl)
      if (!baseUrl) {
        return { mode: 'invalid', code: 'invalid_base_url', message: '直连文字后端地址无效，请填写 http/https 的 OpenAI 兼容 Base URL' }
      }
      const model = requestedModel || backend.text.model?.trim() || ''
      if (!model) {
        return { mode: 'invalid', code: 'text_model_missing', message: '直连文字后端缺少模型名' }
      }
      return {
        mode: 'direct',
        source: 'llm-text',
        backendId: backend.id,
        baseUrl,
        apiKey: backend.text.apiKey ?? '',
        model,
        supportsImages: true,
        provider: backend.text.provider?.trim() || backend.id,
      }
    }
    if (options.desktop) {
      return {
        mode: 'invalid',
        code: 'text_backend_unavailable',
        message: '独立版所选文字后端未配置直连地址，请检查配置后重试',
      }
    }
    const provider = backend.text.provider?.trim() ?? ''
    if (!provider) {
      return { mode: 'invalid', code: 'text_backend_unavailable', message: '文字后端缺少 Provider 或直连地址' }
    }
    return {
      mode: 'harness',
      source: 'llm-text',
      backendId: backend.id,
      provider,
      model: requestedModel || backend.text.model?.trim() || '',
    }
  }
  if (backend.kind === 'muse2api' && backend.muse) {
    if (!backend.muse.capabilities?.chat) {
      return { mode: 'invalid', code: 'muse_chat_disabled', message: '该 Muse 后端未启用文字（聊天）能力' }
    }
    let baseUrl: string
    try {
      baseUrl = normalizeMuseBaseUrl(backend.muse.baseUrl)
    } catch (cause) {
      return {
        mode: 'invalid',
        code: 'invalid_base_url',
        message: cause instanceof Error ? cause.message : 'Muse2API Base URL 无效',
      }
    }
    const model = requestedModel || backend.muse.chatModel?.trim() || ''
    if (!model) {
      return { mode: 'invalid', code: 'text_model_missing', message: 'Muse 后端缺少聊天模型名' }
    }
    return {
      mode: 'direct',
      source: 'muse2api',
      backendId: backend.id,
      baseUrl,
      apiKey: backend.muse.apiKey ?? '',
      model,
      supportsImages: false,
      provider: backend.id,
    }
  }
  return {
    mode: 'invalid',
    code: 'text_backend_unavailable',
    message: '所选后端不支持文字生成，请在设置中重新选择',
  }
}
