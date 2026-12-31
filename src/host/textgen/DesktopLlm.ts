import type { LlmService, StreamChunk } from './types'
import type { SettingsRepository } from '../storage/SettingsRepository'
import { ModelCallError, modelFetchError, modelHttpError } from './modelErrors'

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
      if (!text?.baseUrl) throw new ModelCallError('invalid_config', '请选择已配置的直连文字后端', { retryable: false })
      const model = options.model?.trim() || text.model?.trim()
      if (!model) throw new ModelCallError('invalid_config', '直连文字后端缺少模型名', { retryable: false })
      const url = new URL(`${text.baseUrl.trim().replace(/\/+$/, '')}/chat/completions`)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
        throw new ModelCallError('invalid_config', '直连地址无效', { retryable: false })
      }
      const callerSignal = options.signal && cancel ? AbortSignal.any([options.signal, cancel]) : options.signal ?? cancel
      return { async *stream(): AsyncIterable<StreamChunk> {
        const timeoutSignal = AbortSignal.timeout(120_000)
        const signal = callerSignal ? AbortSignal.any([timeoutSignal, callerSignal]) : timeoutSignal
        let response: Response
        try {
          response = await fetch(url, {
            method: 'POST', signal, redirect: 'error',
            headers: { 'Content-Type': 'application/json', ...(text.apiKey ? { Authorization: `Bearer ${text.apiKey}` } : {}) },
            body: JSON.stringify({ model, stream: true, messages: [
              ...(options.system ? [{ role: 'system', content: options.system }] : []), ...options.messages,
            ], max_tokens: options.maxTokens, temperature: options.temperature, stop: options.stop }),
          })
        } catch (cause) {
          throw modelFetchError(cause, callerSignal, timeoutSignal)
        }
        if (!response.ok) {
          const detail = await response.text().catch(() => '')
          throw modelHttpError(response.status, detail, response.headers.get('retry-after'))
        }
        if (!response.body) throw new ModelCallError('invalid_response', '文字模型未返回响应流', { retryable: false })
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
        let pending = ''
        let finish: string | undefined
        let started = false
        try {
          while (true) {
            const { value, done } = await reader.read()
            pending += value ?? ''
            if (pending.length > 1024 * 1024) throw new ModelCallError('invalid_response', '模型输出帧过大', { retryable: false })
            const lines = pending.split('\n')
            pending = done ? '' : lines.pop() ?? ''
            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              const frame = line.slice(5).trim()
              if (frame === '[DONE]') { finish ??= 'stop'; continue }
              if (!frame) continue
              let data: { error?: unknown; choices?: Array<{ delta?: { content?: string }; finish_reason?: string }>; usage?: { prompt_tokens?: number; completion_tokens?: number } }
              try {
                data = JSON.parse(frame)
              } catch {
                throw new ModelCallError('invalid_response', '文字模型返回了无法解析的流数据', { retryable: false })
              }
              if (data.error) {
                const errorText = typeof data.error === 'string' ? data.error : JSON.stringify(data.error)
                if (/rate.?limit|429|too many requests/i.test(errorText)) {
                  throw new ModelCallError('rate_limit', '文字模型触发限流（HTTP 429），请稍后重试', { retryable: true, retryAfterMs: 5_000, status: 429 })
                }
                throw new ModelCallError('upstream', '模型返回错误，请检查配置或用量', { retryable: false })
              }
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
          if (!finish) throw new ModelCallError('invalid_response', '直连文字模型输出提前中断', { retryable: true })
          if (started) yield { type: 'block-end', index: 0, block: null }
          yield { type: 'finish', reason: finish }
        } catch (cause) {
          if (cause instanceof ModelCallError) throw cause
          throw modelFetchError(cause, callerSignal, timeoutSignal)
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
      } }
    },
  }
}
