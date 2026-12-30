import { isAbsolute, join } from 'node:path'
import { Credentials } from '../src/host/storage/Credentials'
import { createWorkbench } from '../src/host/createWorkbench'
import { storagePathsAt } from '../src/host/storage/paths'

type WirePort = {
  postMessage(value: unknown): void
  on(event: 'message', callback: (event: { data: { type: string } }) => void): void
  on(event: 'close', callback: () => void): void
  start(): void
  close(): void
}
type RequestMessage = { type: 'request'; url: string; method: string; headers: [string, string][]; body?: Uint8Array<ArrayBuffer> }
type Parent = {
  postMessage(value: unknown): void
  on(event: 'message', callback: (event: { data: RequestMessage | { type: 'shutdown' } | { type: 'init'; key: string | null }; ports: WirePort[] }) => void): void
}
const parent = (process as NodeJS.Process & { parentPort?: Parent }).parentPort
if (!parent) throw new Error('Desktop utility process required')
const directory = process.argv.at(-1)
if (!directory || !isAbsolute(directory)) throw new Error('Explicit workspace directory required')
const routes = new Map<string, { methods: readonly string[]; handler: (request: Request) => Response | Promise<Response> }>()
const inFlight = new Set<AbortController>()
let stopping = false
const key = await new Promise<Buffer | undefined>((resolve) => {
  parent.on('message', ({ data }) => {
    if (data.type === 'init') {
      const candidate = typeof data.key === 'string' ? Buffer.from(data.key, 'base64') : undefined
      resolve(candidate?.byteLength === 32 ? candidate : undefined)
    }
  })
  parent.postMessage({ type: 'init-request' })
})
const desktop = await createWorkbench({
  paths: storagePathsAt(directory), desktop: true,
  credentials: new Credentials(join(directory, 'credentials'), key),
  restart: () => parent.postMessage({ type: 'restart' }),
  register(path, methods, handler) {
    if (routes.has(path)) throw new Error(`路由重复：${path}`)
    routes.set(path, { methods, handler })
    return () => { routes.delete(path) }
  },
}, { openmontageEnabled: false })

parent.on('message', ({ data, ports }) => {
  if (data.type === 'shutdown') {
    stopping = true
    for (const request of inFlight) request.abort()
    desktop.dispose()
    process.exit(0)
  }
  if (data.type === 'request' && ports[0]) void serve(data, ports[0])
})
parent.postMessage({ type: 'ready' })

async function dispatch(data: RequestMessage, signal: AbortSignal) {
  const url = new URL(data.url)
  if (url.protocol !== 'app:' || url.host !== 'studio' || url.username || url.password) return new Response(null, { status: 403 })
  if (data.body && data.body.byteLength > 64 * 1024 * 1024) return new Response(null, { status: 413 })
  if (stopping) return new Response(null, { status: 503 })
  const route = routes.get(url.pathname)
  if (!route) return Response.json({ error: '本地接口不存在' }, { status: 404 })
  if (!route.methods.includes(data.method)) return Response.json({ error: '方法不允许' }, { status: 405 })
  try {
    return await route.handler(new Request(url, { method: data.method, headers: data.headers, body: data.body, signal }))
  } catch {
    return Response.json({ error: '本地服务处理失败，请重试' }, { status: 500 })
  }
}

async function serve(data: RequestMessage, port: WirePort) {
  const abort = new AbortController()
  inFlight.add(abort)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let reading = false
  let pending: Uint8Array | undefined
  let offset = 0
  function cleanup() {
    if (abort.signal.aborted) return
    abort.abort()
    inFlight.delete(abort)
    void reader?.cancel().catch(() => {})
  }
  port.on('close', cleanup)
  port.on('message', ({ data }) => {
    if (data.type !== 'pull' || reading || !reader || abort.signal.aborted) return
    reading = true
    void (async () => {
      while (!pending || pending.byteLength === offset) {
        const { done, value } = await reader!.read()
        if (abort.signal.aborted) return
        if (done) { port.postMessage({ type: 'end' }); cleanup(); return }
        pending = value
        offset = 0
      }
      const chunk = pending.slice(offset, offset + 256 * 1024)
      offset += chunk.byteLength
      port.postMessage({ type: 'chunk', chunk })
    })().catch(() => { if (!abort.signal.aborted) { port.postMessage({ type: 'error' }); cleanup() } })
      .finally(() => { reading = false })
  })
  port.start()
  try {
    const reply = await dispatch(data, abort.signal)
    if (abort.signal.aborted) { await reply.body?.cancel(); return }
    reader = reply.body?.getReader()
    port.postMessage({ type: 'headers', status: reply.status, headers: [...reply.headers], body: !!reader })
    if (!reader) cleanup()
  } catch { if (!abort.signal.aborted) { port.postMessage({ type: 'error' }); cleanup() } }
}
