import type { ServerResponse } from 'node:http'

/**
 * A tiny Server-Sent Events writer used by the text-gen route to stream
 * incremental deltas to the browser. Emits `data:` lines and a terminal
 * `event: done` frame so the client knows the stream has finished.
 */

export function startSse(res: ServerResponse): (event: string, data: unknown) => void {
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  return (event, data) => {
    const payload = typeof data === 'string' ? data : JSON.stringify(data)
    res.write(`event: ${event}\ndata: ${payload}\n\n`)
  }
}

export function endSse(send: (event: string, data: unknown) => void): void {
  send('done', '')
}

export function abortSse(res: ServerResponse): void {
  res.end()
}

/** Writes SSE frames incrementally and aborts the producer when the reader leaves. */
export function createSseResponse(
  signal: AbortSignal,
  run: (send: (event: string, data: unknown) => void, signal: AbortSignal) => Promise<void>,
): Response {
  const abort = new AbortController()
  const relay = () => abort.abort(signal.reason)
  if (signal.aborted) relay()
  else signal.addEventListener('abort', relay, { once: true })
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        if (abort.signal.aborted) return
        const payload = typeof data === 'string' ? data : JSON.stringify(data)
        const lines = payload.replace(/\r\n?/g, '\n').split('\n').map((line) => `data: ${line}`).join('\n')
        if ((controller.desiredSize ?? 0) < -4096) {
          abort.abort()
          throw new Error('输出流读取过慢')
        }
        controller.enqueue(encoder.encode(`event: ${event}\n${lines}\n\n`))
      }
      void Promise.resolve().then(() => run(send, abort.signal)).then(
        () => { try { controller.close() } catch { /* reader cancelled */ } },
        (error) => controller.error(error),
      ).finally(() => signal.removeEventListener('abort', relay))
    },
    cancel() { abort.abort() },
  })
  return new Response(stream, { headers: {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  } })
}
