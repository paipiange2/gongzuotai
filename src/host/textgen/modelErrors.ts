import { scrubText } from '../storage/secretScrub'

export type ModelErrorCode =
  | 'invalid_config'
  | 'auth'
  | 'rate_limit'
  | 'timeout'
  | 'aborted'
  | 'network'
  | 'upstream'
  | 'invalid_response'

export class ModelCallError extends Error {
  readonly code: ModelErrorCode
  readonly retryable: boolean
  readonly retryAfterMs: number
  readonly status?: number

  constructor(
    code: ModelErrorCode,
    message: string,
    options: { retryable?: boolean; retryAfterMs?: number; status?: number } = {},
  ) {
    super(message)
    this.name = 'ModelCallError'
    this.code = code
    this.retryable = options.retryable ?? (code === 'rate_limit' || code === 'timeout' || code === 'network')
    this.retryAfterMs = Math.max(0, options.retryAfterMs ?? 0)
    this.status = options.status
  }
}

const DEFAULT_RATE_LIMIT_DELAY_MS = 5_000
const MAX_RETRY_AFTER_MS = 120_000

export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number {
  const raw = value?.trim()
  if (!raw) return DEFAULT_RATE_LIMIT_DELAY_MS
  const seconds = Number(raw)
  if (Number.isFinite(seconds)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, Math.round(seconds * 1000)))
  }
  const at = Date.parse(raw)
  if (Number.isFinite(at)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, at - now))
  }
  return DEFAULT_RATE_LIMIT_DELAY_MS
}

export function modelHttpError(status: number, detail = '', retryAfter?: string | null): ModelCallError {
  const cleanDetail = detail ? scrubText(detail).replace(/\s+/g, ' ').trim().slice(0, 200) : ''
  const suffix = cleanDetail ? `：${cleanDetail}` : ''
  if (status === 401 || status === 403) {
    return new ModelCallError('auth', `文字模型认证失败（HTTP ${status}），请检查 API Key`, {
      retryable: false,
      status,
    })
  }
  if (status === 429) {
    return new ModelCallError('rate_limit', '文字模型触发限流（HTTP 429），请稍后重试', {
      retryable: true,
      retryAfterMs: parseRetryAfter(retryAfter),
      status,
    })
  }
  if (status === 408) {
    return new ModelCallError('timeout', '文字模型请求超时（HTTP 408）', {
      retryable: true,
      status,
    })
  }
  if (status >= 500) {
    return new ModelCallError('upstream', `文字模型服务暂时不可用（HTTP ${status}），请稍后重试${suffix}`, {
      retryable: true,
      status,
    })
  }
  if (status >= 400) {
    return new ModelCallError('invalid_config', `文字模型返回 HTTP ${status}${suffix}`, {
      retryable: false,
      status,
    })
  }
  return new ModelCallError('invalid_response', `文字模型返回异常 HTTP ${status}${suffix}`, {
    retryable: false,
    status,
  })
}

export function modelFetchError(
  cause: unknown,
  callerSignal: AbortSignal | undefined,
  timeoutSignal: AbortSignal | undefined,
): ModelCallError {
  if (callerSignal?.aborted) {
    return new ModelCallError('aborted', '已取消生成', { retryable: false })
  }
  const error = cause instanceof Error ? cause : undefined
  if (timeoutSignal?.aborted || error?.name === 'TimeoutError') {
    return new ModelCallError('timeout', '文字模型请求超时，请检查网络或稍后重试', { retryable: true })
  }
  if (error?.name === 'AbortError') {
    return new ModelCallError('aborted', '已取消生成', { retryable: false })
  }
  const message = scrubText(error?.message ?? String(cause))
  return new ModelCallError('network', `无法连接文字模型：${message}`, { retryable: true })
}
