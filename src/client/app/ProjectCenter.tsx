import { FolderSimple, Plus, ArrowRight } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { CreationRecord } from './workspaceStore'
import { addCreationToProject, createProject, listProjects, markProjectLast, type ProjectSummary } from './hostClient/projects'
import { SectionHeading, type ToastState } from './primitives'

export function ProjectCenter({ creations, onOpenCreation, onToast }: {
  creations: CreationRecord[]
  onOpenCreation: (creation: CreationRecord) => void
  onToast: (message: string, tone?: ToastState['tone']) => void
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = creations.find((item) => item.status !== 'archived')

  const refresh = async () => {
    try { setProjects((await listProjects()).projects) } catch { /* preview mode has no host */ }
  }
  useEffect(() => { void refresh() }, [])

  const addProject = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      const result = await createProject(name)
      setProjects((current) => [result.project, ...current])
      setName('')
      onToast('项目已创建', 'success')
    } catch (cause) { onToast(cause instanceof Error ? cause.message : '项目创建失败', 'warning') }
    finally { setBusy(false) }
  }

  const attachLatest = async (project: ProjectSummary) => {
    if (!latest) { onToast('请先保存一条创作记录', 'warning'); return }
    try {
      const result = await addCreationToProject(project.id, latest.id)
      setProjects((current) => current.map((item) => item.id === project.id ? result.project : item))
      onToast('最近草稿已加入项目', 'success')
    } catch (cause) { onToast(cause instanceof Error ? cause.message : '加入项目失败', 'warning') }
  }

  const openLast = async (project: ProjectSummary) => {
    const creation = project.lastCreationId ? creations.find((item) => item.id === project.lastCreationId) : null
    if (!creation) { onToast('项目还没有可继续的草稿', 'info'); return }
    try {
      await markProjectLast(project.id, creation.id)
      onOpenCreation(creation)
    } catch (cause) { onToast(cause instanceof Error ? cause.message : '打开项目失败', 'warning') }
  }

  return <section className="pa-panel pa-project-center" aria-labelledby="pa-project-center-title">
    <SectionHeading title="项目中心" />
    <p className="pa-muted">把草稿归到同一项目，下一次打开直接继续最近编辑。</p>
    <form className="pa-project-create" onSubmit={(event) => void addProject(event)}>
      <label className="pa-field"><span className="pa-sr-only">项目名称</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：春季品牌内容" maxLength={120} /></label>
      <button type="submit" className="pa-secondary-button" disabled={busy || !name.trim()}><Plus aria-hidden="true" size={17} />新建项目</button>
    </form>
    {projects.length === 0 ? <p className="pa-project-empty">还没有项目，从上面的输入框开始建立第一个项目。</p> : (
      <div className="pa-project-list">
        {projects.slice(0, 4).map((project) => (
          <div className="pa-project-row" key={project.id}>
            <FolderSimple aria-hidden="true" size={22} />
            <div className="pa-project-row__copy"><strong>{project.name}</strong><small>{project.itemCount} 条创作记录</small></div>
            <button type="button" className="pa-link-button" onClick={() => void attachLatest(project)} disabled={!latest}>加入最近草稿</button>
            <button type="button" className="pa-icon-button" aria-label={`打开项目 ${project.name}`} onClick={() => void openLast(project)}><ArrowRight aria-hidden="true" size={18} /></button>
          </div>
        ))}
      </div>
    )}
  </section>
}
