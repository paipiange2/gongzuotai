import type { Context } from '@deepseek-ai/cordis'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createWorkbench, type Config } from './createWorkbench'
import { createOpenMontageEventsHandler } from './api/routes/openmontage'
import { sendWebResponse, toWebRequest } from './api/webServerAdapter'
import type { LlmService } from './textgen/types'

export type { Config } from './createWorkbench'
export const name = 'paipiange'
export const inject = ['webServer', 'connection', 'llm']

/** The official Harness web-server route shape (`kind: 'exact'`). */
interface WebServerService {
  register: (route: { kind: 'exact' | 'prefix'; path: string; handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void> }) => () => void
}

/** The official Harness connection trust-check surface. */
interface ConnectionService {
  requestRejection?: (request: IncomingMessage) => undefined | unknown
}

type HostContext = Context & { webServer?: WebServerService; connection?: ConnectionService; llm?: LlmService }

/** Register shared workbench routes behind the Harness trust boundary. */
export async function apply(ctx: Context, config: Config = {}) {
  const host = ctx as HostContext
  const webServer = host.webServer
  if (!webServer?.register) throw new Error('paipiange: Harness webServer 服务不可用，无法注册 Host API 路由')
  const trust = host.connection?.requestRejection?.bind(host.connection)
  const workbench = await createWorkbench({
    llm: host.llm,
    register(path, methods, handler) {
      return webServer.register({ kind: 'exact', path, async handler(req, res) {
        if (trust && trust(req) !== undefined) {
          await sendWebResponse(res, Response.json({ error: '未授权' }, { status: 401 }))
          return
        }
        if (!methods.includes(req.method ?? '')) {
          await sendWebResponse(res, Response.json({ error: '方法不允许' }, { status: 405 }))
          return
        }
        const controller = new AbortController()
        const abort = () => { if (!res.writableFinished) controller.abort() }
        res.once('close', abort)
        try {
          await sendWebResponse(res, await handler(await toWebRequest(req, controller.signal)))
        } catch (error) {
          if (!res.headersSent && !res.destroyed) await sendWebResponse(res, Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 }))
          else if (!res.destroyed) res.destroy()
        } finally {
          res.off('close', abort)
        }
      } })
    },
  }, config)
  let offEvents: (() => void) | undefined
  try {
    if (workbench.openmontageRepo) {
      const events = createOpenMontageEventsHandler({ repo: workbench.openmontageRepo })
      offEvents = webServer.register({
        kind: 'exact', path: '/api/paipiange.openmontage.project.events',
        async handler(req, res) {
          if (trust && trust(req) !== undefined) {
            await sendWebResponse(res, Response.json({ error: '未授权' }, { status: 401 }))
          } else if (req.method !== 'GET') {
            await sendWebResponse(res, Response.json({ error: '方法不允许' }, { status: 405 }))
          } else events(req, res)
        },
      })
    }
  } catch (error) {
    workbench.dispose()
    throw error
  }
  ctx.effect(() => () => {
    try { offEvents?.() } finally { workbench.dispose() }
  }, 'paipiange.sqlite')
}
