import { dirname, isAbsolute, join } from 'node:path'
import { exportWorkspace, stageRestore, switchWorkspace, WorkspaceBackupError } from './workspaceBackup'
import { inspectLegacyWorkspace } from './legacyPreflight'
import { stageLegacyImport } from './legacyImport'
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
type RequestMessage = { type: 'request'; url: string; method: string; headers: [string, string][]; body?: Uint8Array<ArrayBuffer>; backup?: { operation: 'export' | 'restore' | 'inspect' | 'import'; directory: string } }
type Parent = {
  postMessage(value: unknown): void
  on(event: 'message', callback: (event: { data: RequestMessage | { type: 'shutdown' } | { type: 'ping' } | { type: 'init'; key: string | null; recovering: boolean }; ports: WirePort[] }) => void): void
}
const parent = (process as NodeJS.Process & { parentPort?: Parent }).parentPort
if (!parent) throw new Error('Desktop utility process required')
const directory = process.argv.at(-1) ?? ''
if (!directory || !isAbsolute(directory)) throw new Error('Explicit workspace directory required')
const routes = new Map<string, { methods: readonly string[]; handler: (request: Request) => Response | Promise<Response> }>()
const inFlight = new Set<AbortController>()
let stopping = false
let backupRunning = false
const { key, recovering } = await new Promise<{ key?: Buffer; recovering: boolean }>((resolve) => {
  parent.on('message', ({ data }) => {
    if (data.type === 'init') {
      const candidate = typeof data.key === 'string' ? Buffer.from(data.key, 'base64') : undefined
      resolve({ key: candidate?.byteLength === 32 ? candidate : undefined, recovering: data.recovering === true })
    }
  })
  parent.postMessage({ type: 'init-request' })
})
const transition = await switchWorkspace(directory)
const open = () => createWorkbench({
  paths: storagePathsAt(directory), desktop: true,
  checkWorkspaceOnOpen: recovering,
  credentials: new Credentials(join(directory, 'credentials'), key),
  restart: () => parent.postMessage({ type: 'restart' }),
  register(path, methods, handler) {
    if (routes.has(path)) throw new Error(`路由重复：${path}`)
    routes.set(path, { methods, handler })
    return () => { routes.delete(path) }
  },
}, { openmontageEnabled: false })
let restored: 'completed' | 'rolled-back' | undefined
const desktop = await open().then(async (workbench) => {
  if (transition) {
    try { await transition.complete(); restored = 'completed' }
    catch (error) { workbench.dispose(); throw error }
  }
  return workbench
}).catch(async (error) => {
  if (!transition) throw error
  await transition.rollback()
  restored = 'rolled-back'
  return open()
})

parent.on('message', ({ data, ports }) => {
  if (data.type === 'shutdown') {
    stopping = true
    for (const request of inFlight) request.abort()
    desktop.dispose()
    process.exit(0)
  }
  if (data.type === 'ping' && !stopping) parent.postMessage({ type: 'pong', counts: desktop.unfinishedCounts() })
  if (data.type === 'request' && ports[0]) void serve(data, ports[0])
})
parent.postMessage({ type: 'ready', restored, counts: desktop.unfinishedCounts(), interrupted: desktop.interrupted })

async function dispatch(data: RequestMessage, signal: AbortSignal) {
  const url = new URL(data.url)
  if (url.protocol !== 'app:' || url.host !== 'studio' || url.username || url.password) return new Response(null, { status: 403 })
  if (data.body && data.body.byteLength > 64 * 1024 * 1024) return new Response(null, { status: 413 })
  if (stopping) return new Response(null, { status: 503 })
  if (data.backup) {
    if (data.method !== 'POST' || url.pathname !== '/api/paipiange.desktop.backup.' + data.backup.operation || !isAbsolute(data.backup.directory)) return new Response(null, { status: 403 })
    if (backupRunning) return Response.json({ error: '已有备份操作在进行' }, { status: 409 })
    backupRunning = true
    try {
      const profile = dirname(directory)
      const result = data.backup.operation === 'export'
        ? await exportWorkspace(desktop.storage, data.backup.directory, profile, signal)
        : data.backup.operation === 'inspect' ? await inspectLegacyWorkspace(data.backup.directory, profile, signal)
          : data.backup.operation === 'import' ? await stageLegacyImport(data.backup.directory, profile, desktop.storage, signal)
            : await stageRestore(data.backup.directory, profile, signal)
      return Response.json(result)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      const message = error instanceof WorkspaceBackupError ? error.message
        : data.backup.operation === 'inspect' ? '无法读取旧数据库，请检查目录，或在旧版中正常退出后重试'
          : code === 'ENOSPC' ? '磁盘空间不足，当前工作区没有变更' : '无法完成备份操作，请检查文件是否完整、路径是否可写并重试'
      return Response.json({ error: message }, { status: 422 })
    } finally { backupRunning = false }
  }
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
