import type { LlmService, StreamChunk } from './types'
import type { SettingsRepository } from '../storage/SettingsRepository'

/** Resolve desktop model IDs against the private registry; never switch providers. */
export function createDesktopLlm(settings: SettingsRepository): LlmService {
  const backends = () => settings.listBackendsWithSecrets().filter((b) => b.kind === 'llm-text' && b.text?.baseUrl)
  return {
    listProviders: () => backends().map(({ id, name }) => ({ id, name })),
    async listModels(provider) {
      const text = backends().find((b) => b.id === provider)?.text
      return [...new Set([text?.model, ...(text?.models ?? [])].filter((id): id is string => !!id))].map((id) => ({ id }))
    },
    async prepareCall(options, cancel) {
      const text = backends().find((b) => b.id === options.provider)?.text
      if (!text?.baseUrl) throw new Error('请选择已配置的直连文字后端')
      const model = options.model || text.model
      const url = new URL(`${text.baseUrl.trim().replace(/\/+$/, '')}/chat/completions`)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('直连地址无效')
      return { async *stream(): AsyncIterable<StreamChunk> {
        const signal = AbortSignal.any([AbortSignal.timeout(120_000), ...[options.signal, cancel].filter((s): s is AbortSignal => !!s)])
        const response = await fetch(url, {
          method: 'POST', signal, redirect: 'error',
          headers: { 'Content-Type': 'application/json', ...(text.apiKey ? { Authorization: `Bearer ${text.apiKey}` } : {}) },
          body: JSON.stringify({ model, stream: true, messages: [
            ...(options.system ? [{ role: 'system', content: options.system }] : []), ...options.messages,
          ], max_tokens: options.maxTokens, temperature: options.temperature, stop: options.stop }),
        })
        if (!response.ok || !response.body) throw new Error(`直连文字模型返回 HTTP ${response.status}`)
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
        let pending = ''
        let finish: string | undefined
        let started = false
        try {
          while (true) {
            const { value, done } = await reader.read()
            pending += value ?? ''
            if (pending.length > 1024 * 1024) throw new Error('模型输出帧过大')
            const lines = pending.split('\n')
            pending = done ? '' : lines.pop() ?? ''
            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              const frame = line.slice(5).trim()
              if (frame === '[DONE]') { finish ??= 'stop'; continue }
              if (!frame) continue
              const data = JSON.parse(frame)
              if (data.error) throw new Error('模型返回错误，请检查配置或用量')
              const choice = data.choices?.[0]
              if (typeof choice?.delta?.content === 'string' && choice.delta.content) {
                if (!started) { yield { type: 'block-start', index: 0, blockType: 'text' }; started = true }
                yield { type: 'text-delta', index: 0, text: choice.delta.content }
              }
              if (typeof choice?.finish_reason === 'string') finish = choice.finish_reason
              if (data.usage) yield { type: 'usage', usage: { inputTokens: data.usage.prompt_tokens ?? 0, outputTokens: data.usage.completion_tokens ?? 0 } }
            }
            if (done) break
          }
          if (!finish) throw new Error('直连文字模型输出提前中断')
          if (started) yield { type: 'block-end', index: 0, block: null }
          yield { type: 'finish', reason: finish }
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
      } }
    },
  }
}
