/**
 * 视频生成 · 无头浏览器逐帧截图渲染器
 *
 * 借鉴 dsh-video-workbench 的 HTML5 引擎：启动无头 Edge/Chrome，通过 Chrome
 * DevTools Protocol (CDP) 打开动画页面，逐帧调用 `window.__seekToFrame(n)` 定位，
 * 再用 `Page.captureScreenshot` 抓 JPEG，所有帧顺序写入一个 MJPEG 流文件，交给
 * FFmpeg 合成。仅依赖 Node 内置能力（node:http、node:child_process）与 ws。
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, openSync, writeSync, closeSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer, type Server } from 'node:http'
import { createBrowserWebSocket, type BrowserWebSocket } from '../lib/cdp-websocket'

/** CDP 请求/响应封装，用 ws 包的浏览器风格 WebSocket。 */
class CdpClient {
  private ws: BrowserWebSocket
  private nextId = 1
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>()
  private ready: Promise<void>

  constructor(wsUrl: string) {
    this.ws = createBrowserWebSocket(wsUrl)
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve())
      this.ws.addEventListener('error', (e) => reject(e))
      this.ws.addEventListener('close', () => reject(new Error('渲染浏览器连接已关闭')))
    })
    this.ws.addEventListener('close', () => {
      for (const pending of this.pending.values()) pending.reject(new Error('渲染浏览器连接已关闭'))
      this.pending.clear()
    })
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data))
      if (msg.id != null && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'))
        else p.resolve(msg.result)
      }
    })
  }

  async send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    await this.ready
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  close() {
    try {
      this.ws.close()
    } catch {
      /* ignore */
    }
  }
}

export interface BrowserBin {
  path: string
  label: string
  args?: string[]
  electron?: boolean
}

/** 定位可用的渲染浏览器：优先安装包内置 Electron 渲染进程或显式配置，其次本机 Edge/Chrome。 */
export function findBrowser(): BrowserBin | null {
  const explicit = process.env.PAIPIANGE_BROWSER_PATH?.trim()
  if (explicit && existsSync(explicit)) {
    const app = process.env.PAIPIANGE_BROWSER_APP?.trim()
    return { path: explicit, label: '内置渲染器', args: app ? [app] : [], electron: true }
  }
  const candidates: BrowserBin[] = [
    { path: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', label: 'Edge' },
    { path: 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', label: 'Edge' },
    { path: 'C:/Program Files/Google/Chrome/Application/chrome.exe', label: 'Chrome' },
    { path: 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', label: 'Chrome' },
  ]
  for (const c of candidates) {
    if (existsSync(c.path)) return c
  }
  return null
}

export interface RenderResult {
  mjpegPath: string
  totalFrames: number
  width: number
  height: number
  fps: number
}

export interface RenderHtmlOptions {
  html: string
  totalFrames: number
  width: number
  height: number
  fps: number
  outDir: string
  browser?: BrowserBin
  signal?: AbortSignal
  onProgress?: (frame: number, total: number) => void
}

/** 启动一个极简静态服务器，用内存提供页面（单文件）。 */
function startServer(html: string): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': Buffer.byteLength(html),
          'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; sandbox allow-scripts; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(html)
      } else {
        res.writeHead(404)
        res.end()
      }
    })
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({ server, port: addr.port })
    })
  })
}

/** 启动无头浏览器并等待 DevTools 端口就绪。 */
async function launchBrowser(browser: BrowserBin, width: number, height: number, userDataDir: string, signal: AbortSignal): Promise<{ proc: ChildProcess; wsUrl: string }> {

  const proc = spawn(
    browser.path,
    [
      ...(browser.electron ? [] : ['--headless=new']),
      ...(browser.args ?? []),
      ...(browser.electron ? ['--disable-gpu', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'] : []),
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--disable-gpu-vsync',
      '--run-all-compositor-stages-before-draw',
      '--disable-background-networking',
      '--disable-extensions',
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-dev-shm-usage',
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true, signal, env: browser.electron ? { ...process.env, PAIPIANGE_RENDER_MODE: '1' } : process.env },
  )

  let processError: Error | undefined
  proc.on('error', (error) => { processError = error })
  try {
  // 读取 DevToolsActivePort 文件获取调试端口
  const portFile = join(userDataDir, 'DevToolsActivePort')
  let port = -1
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    signal.throwIfAborted()
    if (processError) throw processError
    if (existsSync(portFile)) {
      const content = readFileSync(portFile, 'utf8').trim().split(/\r?\n/)
      if (content[0]) {
        port = Number(content[0])
        break
      }
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  if (port < 0) throw new Error('无头浏览器启动超时，未获取 DevTools 端口')

  // 通过 /json/list 获取页面目标 wsUrl
  let wsUrl = ''
  const wsDeadline = Date.now() + 10000
  while (Date.now() < wsDeadline && !wsUrl) {
    signal.throwIfAborted()
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = (await res.json()) as Array<{ type: string; webSocketDebuggerUrl: string }>
      const page = list.find((t) => t.type === 'page')
      if (page?.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl
    } catch {
      /* retry */
    }
    if (!wsUrl) await new Promise((r) => setTimeout(r, 100))
  }
  if (!wsUrl) throw new Error('未获取到页面 WebSocket 调试地址')

  return { proc, wsUrl }
  } catch (error) { proc.kill(); throw error }
}

const OFFLINE_FONTS = [
  { family: 'PaipiangeSans', file: 'NotoSansSC-VF.woff2', weight: '100 900' },
  { family: 'PaipiangeSerif', file: 'SourceHanSerifSC-Heavy.woff2', weight: '400 900' },
] as const

let cachedFontCss: string | undefined

function findOfflineFontDir(): string | null {
  const candidates = [
    process.env.PAIPIANGE_FONT_DIR?.trim(),
    process.env.PAIPIANGE_RESOURCES_DIR?.trim() ? join(process.env.PAIPIANGE_RESOURCES_DIR!.trim(), 'fonts') : '',
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ? join((process as NodeJS.Process & { resourcesPath?: string }).resourcesPath!, 'fonts') : '',
    resolve('src/host/videoEngine/packages/shared/fonts'),
  ]
  for (const dir of candidates) {
    if (dir && OFFLINE_FONTS.some((font) => existsSync(join(dir, font.file)))) return dir
  }
  return null
}

/** 把随包 OFL 中文字体以内联 data URI 注入待渲染 HTML，离线环境不依赖系统中文字体。 */
export function injectOfflineFonts(html: string): string {
  if (cachedFontCss === undefined) {
    const dir = findOfflineFontDir()
    if (!dir) {
      cachedFontCss = ''
    } else {
      const faces = OFFLINE_FONTS.flatMap((font) => {
        const file = join(dir, font.file)
        if (!existsSync(file)) return []
        const data = readFileSync(file).toString('base64')
        return [`@font-face{font-family:"${font.family}";src:url(data:font/woff2;base64,${data}) format("woff2");font-weight:${font.weight};font-style:normal;font-display:block}`]
      })
      cachedFontCss = faces.length > 0
        ? `<style id="paipiange-offline-fonts">${faces.join('')}html,body{font-family:"PaipiangeSans",system-ui,sans-serif}</style>`
        : ''
    }
  }
  return cachedFontCss ? `${html}${cachedFontCss}` : html
}

/**
 * 逐帧截图，把 JPEG 顺序写入 MJPEG 流文件。
 */
export async function renderHtmlToMjpeg(options: RenderHtmlOptions): Promise<RenderResult> {
  const { html, totalFrames, width, height, fps, outDir, onProgress } = options
  const browser = options.browser ?? findBrowser()
  if (!browser) throw new Error('未找到可用的无头浏览器（Edge/Chrome）')

  mkdirSync(outDir, { recursive: true })
  const mjpegPath = join(outDir, 'frames.mjpeg')
  const userDataDir = mkdtempSync(join(tmpdir(), 'paipiange-cdp-'))
  const signal = AbortSignal.any([AbortSignal.timeout(180_000), ...(options.signal ? [options.signal] : [])])
  let fd: number | undefined
  let server: Server | undefined
  let child: ChildProcess | undefined
  let client: CdpClient | undefined
  const abort = () => client?.close()
  signal.addEventListener('abort', abort, { once: true })
  try {
    fd = openSync(mjpegPath, 'w')
    const hosting = await startServer(injectOfflineFonts(html))
    server = hosting.server
    const { proc, wsUrl } = await launchBrowser(browser, width, height, userDataDir, signal)
    child = proc
    const cdp = client = new CdpClient(wsUrl)
    const { port } = hosting
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await cdp.send('Page.enable')
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` })

    // 等待页面就绪（document complete + 字体），并确认随包中文字体已实际加载。
    await new Promise((r) => setTimeout(r, 600))
    const fontProbe = await cdp.send('Runtime.evaluate', {
      expression: `(async()=>{try{await document.fonts.ready}catch{};return {sans:document.fonts.check('28px PaipiangeSans','拍片哥'),serif:document.fonts.check('28px PaipiangeSerif','拍片哥')}})()`,
      awaitPromise: true,
      returnByValue: true,
    })
    if (cachedFontCss && !fontProbe?.result?.value?.sans) throw new Error('随包离线中文字体加载失败')

    for (let f = 0; f < totalFrames; f++) {
      signal.throwIfAborted()
      await cdp.send('Runtime.evaluate', {
        expression: `Promise.resolve(window.__seekToFrame ? window.__seekToFrame(${f}) : null).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`,
        awaitPromise: true,
      })
      const shot = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 90,
        optimizeForSpeed: true,
      })
      const jpg = Buffer.from(shot.data, 'base64')
      writeSync(fd, jpg)
      onProgress?.(f + 1, totalFrames)
    }
  } finally {
    signal.removeEventListener('abort', abort)
    client?.close()
    if (fd !== undefined) closeSync(fd)
    if (child && child.exitCode === null && child.signalCode === null) {
      const ended = new Promise<void>((resolve) => child!.once('close', () => resolve()))
      if (process.platform === 'win32' && child.pid) {
        try {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
          killer.on('error', () => child!.kill())
        } catch { child.kill() }
      } else child.kill()
      const grace = new Promise<void>((resolve) => setTimeout(resolve, 3000).unref())
      await Promise.race([ended, grace])
    }
    server?.closeAllConnections()
    server?.close()
    try { rmSync(userDataDir, { recursive: true, force: true, maxRetries: 2 }) } catch { /* Chromium may still be releasing files */ }
  }

  return { mjpegPath, totalFrames, width, height, fps }
}
