import { error, json, type ApiDeps, type RegisterRoute } from './shared'

export function registerProjectRoutes(deps: ApiDeps, register: RegisterRoute) {
  const { projects, creations } = deps
  register('/api/paipiange.projects', ['GET', 'POST'], async (request) => {
    if (request.method === 'GET') return json({ projects: projects.list() })
    const body = await request.json().catch(() => null) as { name?: string; description?: string } | null
    if (!body || typeof body.name !== 'string') return error('缺少项目名称')
    try { return json({ project: projects.create(body.name, body.description) }, 201) }
    catch (cause) { return error(cause instanceof Error ? cause.message : '项目创建失败') }
  })
  register('/api/paipiange.project.item', ['POST'], async (request) => {
    const body = await request.json().catch(() => null) as { projectId?: string; creationId?: string } | null
    if (!body?.projectId || !body.creationId) return error('缺少 projectId 或 creationId')
    try {
      const project = projects.addCreation(body.projectId, body.creationId)
      return project ? json({ project }) : error('项目不存在', 404)
    } catch (cause) { return error(cause instanceof Error ? cause.message : '加入项目失败') }
  })
  register('/api/paipiange.project.open', ['POST'], async (request) => {
    const body = await request.json().catch(() => null) as { projectId?: string; creationId?: string } | null
    if (!body?.projectId || !body.creationId) return error('缺少 projectId 或 creationId')
    if (!creations.getById(body.creationId)) return error('创作记录不存在', 404)
    const project = projects.markLast(body.projectId, body.creationId)
    return project ? json({ project }) : error('项目不存在', 404)
  })
}
