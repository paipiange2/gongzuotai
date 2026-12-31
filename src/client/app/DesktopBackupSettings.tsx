import { ArrowCounterClockwise, Database, DownloadSimple } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { apiFetch } from './hostClient/client'
import { restartApp } from './hostClient'
import { downloadBrowserDrafts, importBrowserDraftsFile } from './browserDrafts'
import type { ToastState } from './primitives'

export function DesktopBackupSettings({ onToast }: { onToast: (message: string, tone?: ToastState['tone']) => void }) {
  const [working, setWorking] = useState<'export' | 'restore' | 'restart' | 'inspect' | 'import' | 'draft' | null>(null)
  const draftInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState('')
  const inspect = async () => {
    setWorking('inspect')
    setStatus('正在读取旧库和核对素材…')
    try {
      const result = await apiFetch<{ cancelled?: boolean; schema: number; records: Record<string, number>; assets: number; linkedSettings: number; missing: number; changed: number; external: number; minimumBytes: number; enoughSpaceForMinimum: boolean }>('.desktop.backup.inspect', { method: 'POST' })
      if (result.cancelled) { setStatus('已取消预检。'); return }
      setStatus(`旧库版本 ${result.schema}，作品 ${result.records.creations ?? 0} 项，任务 ${result.records.tasks ?? 0} 项，素材 ${result.assets} 项（缺失 ${result.missing}，大小不符 ${result.changed}，外部或不受支持引用 ${result.external}）。估算至少需要 ${Math.ceil(result.minimumBytes / 1048576)} MiB，${result.enoughSpaceForMinimum ? '当前磁盘满足估算下限' : '当前空间不足'}。发现 ${result.linkedSettings} 项连接配置类别。仅完成预检，未导入或修改旧版数据。`)
    } catch (error) { setStatus(error instanceof Error ? error.message : '无法预检旧库') }
    finally { setWorking(null) }
  }
  const restart = async () => {
    setWorking('restart')
    try { await restartApp(); setStatus('正在重启工作台…') }
    catch { setStatus('请关闭并重新打开工作台，让恢复生效。'); setWorking(null) }
  }
  const run = async (operation: 'export' | 'restore' | 'import') => {
    setWorking(operation)
    setStatus(operation === 'export' ? '正在选择位置或复制作品…' : operation === 'import' ? '正在选择旧版目录、校验素材与数据库…' : '正在选择或校验备份…')
    try {
      const result = await apiFetch<{ name?: string; files?: number; bytes?: number; records?: Record<string, number>; assets?: number; externalAssets?: number; settingsMigrated?: number; protectedSettingsExcluded?: number; cancelled?: boolean }>(`.desktop.backup.${operation}`, { method: 'POST' })
      if (result.cancelled) { setStatus('已取消。'); return }
      if (operation === 'export') {
        setStatus(`已保存 ${result.name}，共 ${result.files} 个文件。`)
        onToast('作品备份已保存', 'success')
      } else if (operation === 'import') {
        setPending(true)
        setStatus(`已校验并准备导入：作品 ${result.records?.creations ?? 0} 项，任务 ${result.records?.tasks ?? 0} 项，素材 ${result.files ?? 0} 个文件（${Math.ceil((result.bytes ?? 0) / 1048576)} MiB），迁移非敏感设置 ${result.settingsMigrated ?? 0} 项，排除连接配置 ${result.protectedSettingsExcluded ?? 0} 类，跳过外部引用 ${result.externalAssets ?? 0} 项。重启后切换，原工作区保留。`)
        onToast('旧版数据已准备导入', 'success')
      } else {
        setPending(true)
        setStatus(`已校验 ${result.files} 个文件。重启后恢复生效，原工作区将保留。`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '备份操作失败'
      setStatus(message)
      onToast(message, 'warning')
    } finally { setWorking(null) }
  }
  const exportDrafts = () => {
    try {
      const result = downloadBrowserDrafts()
      setStatus(`已导出 ${result.entries} 项浏览器草稿或偏好，请妥善保管该文件。`)
      onToast('浏览器草稿已导出', 'success')
    } catch (error) { setStatus(error instanceof Error ? error.message : '草稿导出失败') }
  }
  const importDrafts = async (file: File) => {
    setWorking('draft')
    try {
      const result = await importBrowserDraftsFile(file)
      setStatus(`已导入 ${result.imported} 项浏览器草稿或偏好${result.skipped ? `，跳过 ${result.skipped} 项已有记录` : ''}。刷新页面后生效。`)
      onToast('浏览器草稿已导入', 'success')
    } catch (error) { setStatus(error instanceof Error ? error.message : '草稿导入失败') }
    finally { setWorking(null); if (draftInput.current) draftInput.current.value = '' }
  }
  return <section className="pa-panel pa-setting-card" aria-labelledby="pa-desktop-backup-title">
    <div className="pa-setting-card__icon"><Database aria-hidden="true" size={23} /></div>
    <div className="pa-backup-settings">
      <h2 id="pa-desktop-backup-title">备份与恢复</h2>
      <p>备份包括已保存的作品、素材和导出文件。请选择磁盘位置，并保留整个备份文件夹。</p>
      <p className="pa-muted">未保存的编辑草稿、浏览器偏好和连接凭据不会备份。恢复后的待执行任务和公众号计划需要手动继续。</p>
      <div className="pa-desktop-backup-actions">
        <button type="button" className="pa-secondary-button" disabled={!!working || pending} onClick={() => void run('export')}><DownloadSimple aria-hidden="true" size={18} />导出备份</button>
        <button type="button" className="pa-secondary-button" disabled={!!working || pending} onClick={() => void run('restore')}><ArrowCounterClockwise aria-hidden="true" size={18} />从备份恢复</button>
        <button type="button" className="pa-secondary-button" disabled={!!working || pending} onClick={() => void inspect()}>预检旧版数据</button>
        <button type="button" className="pa-secondary-button" disabled={!!working || pending} onClick={() => void run('import')}>导入旧版数据</button>
        <button type="button" className="pa-secondary-button" disabled={!!working || pending} onClick={exportDrafts}>导出浏览器草稿</button>
        <button type="button" className="pa-secondary-button" disabled={!!working || pending} onClick={() => draftInput.current?.click()}>导入浏览器草稿</button>
        <input ref={draftInput} type="file" accept="application/json,.json" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void importDrafts(file) }} />
        {pending && <button type="button" className="pa-secondary-button" disabled={!!working} onClick={() => void restart()}>重启并导入</button>}
      </div>
      <p role="status" aria-live="polite">{status}</p>
    </div>
  </section>
}
