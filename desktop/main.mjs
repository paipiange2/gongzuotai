import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, Menu, MessageChannelMain, protocol, safeStorage, session, shell, utilityProcess } from 'electron'

const studio = 'app://studio'
const allowedMethods = new Set(['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'])
const maximumBody = 64 * 1024 * 1024
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const csp = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true,
} }])

function isStudio(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'app:' && url.host === 'studio' && !url.username && !url.password
  } catch { return false }
}

function collectFiles(directory, prefix = '') {
  const paths = new Map()
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, item.name)
    const route = `${prefix}/${item.name}`
    if (item.isDirectory()) for (const [key, value] of collectFiles(path, route)) paths.set(key, value)
    else if (item.isFile()) {
      const extension = item.name.slice(item.name.lastIndexOf('.'))
      if (Object.hasOwn(mime, extension)) paths.set(route, [path, mime[extension]])
    }
  }
  return paths
}

let win, backend, available = false, quitting = false, relaunched = false, recoveryCount = 0
const active = new Set()
const unavailable = () => Response.json({ error: '本地服务正在启动或恢复，请稍后重试' }, { status: 503 })

async function readBody(request) {
  if (!request.body) return
  const reader = request.body.getReader()
  const parts = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maximumBody) { await reader.cancel(); throw new RangeError('请求体过大') }
      parts.push(value)
    }
    const body = new Uint8Array(size)
    let offset = 0
    for (const part of parts) { body.set(part, offset); offset += part.byteLength }
    return body
  } finally { reader.releaseLock() }
}

async function sendRequest(request, backup) {
  const process = backend
  if (!available || !process || quitting) return unavailable()
  if (active.size >= 48) return Response.json({ error: '并发请求过多' }, { status: 429 })
  if (Number(request.headers.get('content-length')) > maximumBody) return Response.json({ error: '请求体过大' }, { status: 413 })
  let body
  try { body = await readBody(request) } catch { return Response.json({ error: '无法读取请求体或内容过大' }, { status: 413 }) }
  if (request.signal.aborted || process !== backend || !available || active.size >= 48) return unavailable()
  const { port1, port2 } = new MessageChannelMain()
  return new Promise((resolve) => {
    let streamController, closed = false, sentHeaders = false
    const timeout = setTimeout(() => close(true), backup ? 7_200_000 : 120_000)
    const onAbort = () => close(true)
    function close(failed = false) {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      active.delete(close)
      request.signal.removeEventListener('abort', onAbort)
      port1.close()
      if (!sentHeaders) resolve(unavailable())
      else if (failed) { try { streamController?.error(new Error('本地服务连接已中断')) } catch { /* already cancelled */ } }
    }
    active.add(close)
    request.signal.addEventListener('abort', onAbort, { once: true })
    port1.on('close', () => close(true))
    port1.on('message', ({ data }) => {
      if (closed) return
      if (data.type === 'headers' && !sentHeaders) {
        const stream = data.body ? new ReadableStream({
          start(controller) { streamController = controller },
          pull() { if (!closed) port1.postMessage({ type: 'pull' }) },
          cancel() { close() },
        }, { highWaterMark: 0 }) : null
        const headers = new Headers(data.headers)
        headers.set('X-Content-Type-Options', 'nosniff')
        headers.set('Content-Security-Policy', "default-src 'none'; sandbox")
        if (/^(?:text\/html|application\/xhtml\+xml)\b/i.test(headers.get('Content-Type') ?? '')) {
          headers.set('Content-Type', 'application/octet-stream')
          headers.set('Content-Disposition', 'attachment')
        }
        clearTimeout(timeout)
        sentHeaders = true
        resolve(new Response(stream, { status: data.status, headers }))
        if (!data.body) close()
      } else if (data.type === 'chunk') streamController?.enqueue(data.chunk)
      else if (data.type === 'end') { streamController?.close(); close() }
      else if (data.type === 'error') close(true)
    })
    port1.start()
    try { process.postMessage({ type: 'request', url: request.url, method: request.method, headers: [...request.headers], body, backup }, [port2]) }
    catch { close(true); port2.close() }
  })
}

const home = `${studio}/`
const appDir = app.getAppPath()
if (process.platform === 'win32' && process.env.LOCALAPPDATA && !app.commandLine.hasSwitch('user-data-dir')) {
  const installData = join(process.env.LOCALAPPDATA, 'paipiange')
  app.setPath('userData', installData)
}
const workspaceData = app.getPath('userData')
mkdirSync(workspaceData, { recursive: true })
const desktopSessionName = 'persist:paipiange-studio'
const sessionData = join(workspaceData, 'browser')
app.setPath('sessionData', sessionData)
app.setAppUserModelId('paipiange.desktop')

function unlockCredentials() {
  if (process.platform !== 'win32' || !safeStorage.isEncryptionAvailable()) return null
  const path = join(workspaceData, 'credentials.key')
  try { return safeStorage.decryptString(readFileSync(path)) }
  catch (error) {
    if (error.code !== 'ENOENT') return null
    try {
      const value = randomBytes(32).toString('base64')
      mkdirSync(workspaceData, { recursive: true })
      const temp = `${path}.${randomBytes(8).toString('hex')}.tmp`
      writeFileSync(temp, safeStorage.encryptString(value), { flag: 'wx', mode: 0o600 })
      renameSync(temp, path)
      return value
    } catch { return null }
  }
}

function startBackend() {
  const worker = utilityProcess.fork(join(appDir, 'backend', 'worker.mjs'), [join(workspaceData, 'workspace')], {
    serviceName: '拍片哥工作台后台', stdio: 'ignore',
  })
  backend = worker
  const deadline = setTimeout(() => { if (backend === worker && !available) worker.kill() }, 25_000)
  worker.on('message', (message) => {
    if (backend !== worker) return
    if (message.type === 'init-request') worker.postMessage({ type: 'init', key: unlockCredentials() })
    else if (message.type === 'ready') {
      available = true; clearTimeout(deadline)
      if (message.restored === 'rolled-back') void dialog.showMessageBox(win, { type: 'warning', message: '恢复没有生效', detail: '无法启动恢复后的工作区，已切回恢复前的数据。' })
    }
    else if (message.type === 'restart' && !quitting) {
      setTimeout(() => { relaunched = true; app.relaunch(); app.quit() }, 400).unref()
    }
  })
  worker.on('exit', () => {
    clearTimeout(deadline)
    if (backend !== worker) return
    available = false
    backend = undefined
    for (const close of active) close(true)
    if (quitting) app.quit()
    else if (++recoveryCount <= 3) setTimeout(startBackend, 750 * recoveryCount)
    else void dialog.showMessageBox(win, { type: 'error', message: '本地工作台服务无法启动', detail: '请重新打开工作台。数据仍位于工作台的独立数据目录。' })
  })
}

let backupDialogOpen = false
async function workspaceBackup(request, operation) {
  if (request.method !== 'POST') return Response.json({ error: '方法不允许' }, { status: 405 })
  if (!available || !win || win.isDestroyed() || win.webContents.getURL() !== home) return unavailable()
  if (backupDialogOpen) return Response.json({ error: '已有备份操作在进行' }, { status: 409 })
  backupDialogOpen = true
  try {
    const selected = await dialog.showOpenDialog(win, {
      title: operation === 'export' ? '选择保存备份的位置' : '选择要恢复的 .paipiange-backup 文件夹',
      properties: operation === 'export' ? ['openDirectory', 'createDirectory'] : ['openDirectory'],
    })
    if (selected.canceled || selected.filePaths.length !== 1) return Response.json({ cancelled: true })
    if (operation === 'restore') {
      const confirm = await dialog.showMessageBox(win, {
        type: 'warning', message: '恢复这个备份？', detail: '工作台会校验备份。重启后切换到备份中的作品，原工作区会保留。连接凭据需要重新配置。',
        buttons: ['取消', '校验并准备恢复'], defaultId: 0, cancelId: 0, noLink: true,
      })
      if (confirm.response !== 1) return Response.json({ cancelled: true })
    }
    const response = await sendRequest(request, { operation, directory: selected.filePaths[0] })
    // Keep the single-operation guard until the worker has finished streaming its small result.
    return new Response(await response.text(), { status: response.status, headers: response.headers })
  } catch { return Response.json({ error: '无法完成备份操作，请重试' }, { status: 500 }) }
  finally { backupDialogOpen = false }
}

function openWindow(studioSession) {
  win = new BrowserWindow({ width: 1280, height: 774, minWidth: 360, minHeight: 500, show: false, title: '拍片哥工作台',
    backgroundColor: '#1d140e', webPreferences: { session: studioSession, sandbox: true, contextIsolation: true,
      nodeIntegration: false, webviewTag: false, devTools: !app.isPackaged } })
  win.webContents.on('will-navigate', (event, url) => {
    if (url === home) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url).catch(() => {})
  })
  win.webContents.on('will-frame-navigate', (event, details) => { if (!details.isMainFrame) event.preventDefault() })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url).catch(() => {})
    return { action: 'deny' }
  })
  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => { win = undefined })
  void win.loadURL(home)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus() })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', (event) => {
    if (!backend) return
    event.preventDefault()
    if (quitting) return
    quitting = true
    for (const close of active) close(true)
    backend.postMessage({ type: 'shutdown' })
    const worker = backend
    setTimeout(() => worker.kill(), 5000).unref()
  })
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    const studioSession = session.fromPartition(desktopSessionName)
    studioSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    studioSession.setPermissionCheckHandler(() => false)
    const files = collectFiles(join(appDir, 'renderer'))
    studioSession.protocol.handle('app', async (request) => {
      if (!isStudio(request.url)) return new Response(null, { status: 404 })
      const { pathname } = new URL(request.url)
      if (pathname.startsWith('/api/')) {
        if (!/^\/api\/paipiange\.[a-z0-9.]+$/.test(pathname) || !allowedMethods.has(request.method)) return new Response(null, { status: 404 })
        const origin = request.headers.get('Origin')
        const referer = request.headers.get('Referer')
        if ((origin && origin !== studio) || (referer && !isStudio(referer)) || request.headers.get('Sec-Fetch-Mode') === 'navigate') return new Response(null, { status: 403 })
        if (pathname === '/api/paipiange.desktop.backup.export') return workspaceBackup(request, 'export')
        if (pathname === '/api/paipiange.desktop.backup.restore') return workspaceBackup(request, 'restore')
        return sendRequest(request)
      }
      const file = files.get(pathname === '/' ? '/index.html' : pathname)
      if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) return new Response(null, { status: 404 })
      return new Response(request.method === 'HEAD' ? null : readFileSync(file[0]), { headers: {
        'Content-Type': file[1], 'Content-Length': String(statSync(file[0]).size),
        'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff',
      } })
    })
    startBackend()
    openWindow(studioSession)
  }).catch(() => { if (!relaunched) dialog.showErrorBox('拍片哥工作台', '无法初始化桌面工作台'); app.quit() })
}
