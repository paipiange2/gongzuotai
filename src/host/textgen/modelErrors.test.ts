import { describe, expect, it } from 'vitest'
import { ModelCallError, modelFetchError, modelHttpError, parseRetryAfter } from './modelErrors'

describe('modelErrors', () => {
  it('classifies authentication failures as non-retryable', () => {
    const error = modelHttpError(401, 'invalid key')
    expect(error).toBeInstanceOf(ModelCallError)
    expect(error.code).toBe('auth')
    expect(error.retryable).toBe(false)
    expect(error.message).toContain('HTTP 401')
    expect(error.message).not.toContain('invalid key')
  })

  it('classifies rate limits with Retry-After delay', () => {
    expect(parseRetryAfter('7')).toBe(7000)
    expect(parseRetryAfter('')).toBe(5000)
    expect(parseRetryAfter('9999')).toBe(120000)
    const error = modelHttpError(429, 'slow down', '7')
    expect(error.code).toBe('rate_limit')
    expect(error.retryable).toBe(true)
    expect(error.retryAfterMs).toBe(7000)
  })

  it('marks 5xx retryable and other 4xx non-retryable while scrubbing details', () => {
    const server = modelHttpError(503, 'Bearer sk-live-secret')
    expect(server.code).toBe('upstream')
    expect(server.retryable).toBe(true)
    expect(server.message).not.toContain('sk-live-secret')
    const bad = modelHttpError(404, 'not found')
    expect(bad.code).toBe('invalid_config')
    expect(bad.retryable).toBe(false)
  })

  it('distinguishes caller abort, timeout, and network failures', () => {
    const controller = new AbortController()
    controller.abort()
    expect(modelFetchError(new DOMException('aborted', 'AbortError'), controller.signal, undefined).code).toBe('aborted')
    const timeout = AbortSignal.timeout(1)
    expect(modelFetchError(new DOMException('timeout', 'TimeoutError'), undefined, timeout).code).toBe('timeout')
    expect(modelFetchError(new TypeError('fetch failed'), undefined, undefined).code).toBe('network')
  })
})
