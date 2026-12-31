import { ArrowClockwise, Archive, FileArrowDown } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import type { DesktopVideoArchiveAsset, DesktopVideoArchiveResult } from '../../shared/desktop/videoArchive'
import { getDesktopVideoArchive } from './hostClient'
import { formatLocalTime, type ToastState } from './primitives'

const statusLabels: Record<string, string> = {
  draft: '草稿',
  queued: '排队中',
  running: '运行中',
  awaiting_approval: '待确认',
  paused: '已暂停',
  needs_reconciliation: '待核对',
  failed: '失败',
  cancelling: '取消中',
  cancelled: '已取消',
  succeeded: '已完成',
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export function DesktopVideoArchive({ onToast }: { onToast: (message: string, tone?: ToastState['tone']) => void }) {
  const [data, setData] = useState<DesktopVideoArchiveResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await getDesktopVideoArchive())
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '无法读取历史视频项目'
      setError(message)
      onToast(message, 'warning')
    } finally {
      setLoading(false)
    }
  }, [onToast])

  useEffect(() => { void load() }, [load])

  const downloadAsset = async (asset: DesktopVideoArchiveAsset) => {
    if (downloadingId) return
    setDownloadingId(asset.assetId)
    try {
      const response = await fetch(`/api/paipiange.asset?id=${encodeURIComponent(asset.assetId)}`)
      if (!response.ok) throw new Error(`读取文件失败（HTTP ${response.status}）`)
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = asset.name.replace(/[\\/:*?"<>|]/g, '_') || 'asset'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      onToast(`已开始下载 ${asset.name}`, 'success')
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '读取文件失败', 'warning')
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="pa-archive">
      <section className="pa-panel pa-archive-note">
        <div>
          <h2>历史视频项目归档（只读）</h2>
          <p>{data?.note ?? '独立版只读展示旧视频项目记录与已归入素材库的文件；OpenMontage 高级流水线不在本版范围。'}</p>
        </div>
        <button type="button" className="pa-secondary-button" onClick={() => void load()} disabled={loading}>
          <ArrowClockwise aria-hidden="true" size={16} />刷新
        </button>
      </section>
      {loading && !data ? (
        <section className="pa-panel pa-large-empty"><h2>正在读取历史视频项目…</h2></section>
      ) : error && !data ? (
        <section className="pa-panel pa-large-empty">
          <div className="pa-large-empty__icon"><Archive aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>读取历史视频项目失败</h2>
          <p>{error}</p>
          <button type="button" className="pa-secondary-button" onClick={() => void load()}>重试</button>
        </section>
      ) : !data || data.items.length === 0 ? (
        <section className="pa-panel pa-large-empty">
          <div className="pa-large-empty__icon"><Archive aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>暂无历史视频项目</h2>
          <p>旧版工作台导入或备份恢复携带的视频项目记录会出现在这里；基础视频成片请在素材库或导出目录查看。</p>
        </section>
      ) : (
        <>
          <p className="pa-archive-count">共 {data.total} 个历史项目{data.total > data.items.length ? `，展示最近 ${data.items.length} 个` : ''}</p>
          <div className="pa-archive-list">
            {data.items.map((item) => (
              <article key={item.id} className="pa-panel pa-archive-card">
                <header>
                  <div>
                    <h3>{item.title}</h3>
                    <p className="pa-archive-meta">
                      <span className="pa-status-badge">{statusLabels[item.status] ?? item.status}</span>
                      <span>{item.pipeline}</span>
                      {item.sourceType && <span>来源：{item.sourceType}</span>}
                      <span>更新于 {formatLocalTime(item.updatedAt)}</span>
                      {item.archivedAt && <span>归档于 {formatLocalTime(item.archivedAt)}</span>}
                    </p>
                  </div>
                </header>
                {item.assets.length > 0 ? (
                  <ul className="pa-archive-assets">
                    {item.assets.map((asset) => (
                      <li key={asset.assetId}>
                        <div>
                          <strong>{asset.name}</strong>
                          <span>{asset.type} · {asset.mimeType} · {formatSize(asset.sizeBytes)}</span>
                        </div>
                        <button type="button" className="pa-secondary-button" disabled={downloadingId === asset.assetId} onClick={() => void downloadAsset(asset)}>
                          <FileArrowDown aria-hidden="true" size={16} />{downloadingId === asset.assetId ? '正在读取…' : '下载文件'}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="pa-archive-empty">没有已归入素材库的可打开文件。</p>
                )}
                {item.unmanagedArtifactCount > 0 && (
                  <p className="pa-archive-warning">另有 {item.unmanagedArtifactCount} 条渲染/中间产物记录未归入素材库或已删除，独立版不提供这些文件，请回到原环境查看。</p>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
