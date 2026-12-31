import type Database from 'better-sqlite3'
import type {
  DesktopVideoArchiveAsset,
  DesktopVideoArchiveItem,
  DesktopVideoArchiveResult,
} from '../shared/desktop/videoArchive'

export const desktopVideoArchiveNote = '独立版只读展示旧视频项目记录与已归入素材库的文件；OpenMontage 工作目录、未入库渲染文件及远程引擎状态不会导入，需回到原环境查看。'

interface ProjectRow {
  id: string
  title: string
  pipeline: string
  status: string
  current_stage: string | null
  source_type: string | null
  updated_at: string
  archived_at: string | null
}

interface ArtifactRow {
  artifact_id: string
  asset_id: string | null
  stage_key: string
  type: string
  created_at: string
  name: string | null
  mime_type: string | null
  size_bytes: number | null
  deleted_at: string | null
}

const archiveLimit = 200

export function listDesktopVideoArchive(db: Database.Database): DesktopVideoArchiveResult {
  const total = (db.prepare('SELECT COUNT(*) AS count FROM video_projects').get() as { count: number }).count
  const projects = db.prepare(`
    SELECT id, title, pipeline, status, current_stage, source_type, updated_at, archived_at
    FROM video_projects
    ORDER BY updated_at DESC, id ASC
    LIMIT ?
  `).all(archiveLimit) as ProjectRow[]
  const artifactQuery = db.prepare(`
    SELECT a.id AS artifact_id, a.asset_id, a.stage_key, a.type, a.created_at,
           s.name, s.mime_type, s.size_bytes, s.deleted_at
    FROM video_project_artifacts a
    LEFT JOIN assets s ON s.id = a.asset_id
    WHERE a.project_id = ?
    ORDER BY a.created_at DESC, a.id ASC
  `)
  const items: DesktopVideoArchiveItem[] = projects.map((project) => {
    const rows = artifactQuery.all(project.id) as ArtifactRow[]
    const assets: DesktopVideoArchiveAsset[] = []
    const seen = new Set<string>()
    let unmanagedArtifactCount = 0
    for (const row of rows) {
      if (!row.asset_id || !row.name || row.deleted_at) {
        unmanagedArtifactCount += 1
        continue
      }
      if (seen.has(row.asset_id)) continue
      seen.add(row.asset_id)
      assets.push({
        assetId: row.asset_id,
        artifactId: row.artifact_id,
        stageKey: row.stage_key,
        type: row.type,
        name: row.name,
        mimeType: row.mime_type ?? 'application/octet-stream',
        sizeBytes: row.size_bytes ?? 0,
        createdAt: row.created_at,
      })
    }
    return {
      id: project.id,
      title: project.title,
      pipeline: project.pipeline,
      status: project.status,
      currentStage: project.current_stage,
      sourceType: project.source_type,
      updatedAt: project.updated_at,
      archivedAt: project.archived_at,
      assets,
      unmanagedArtifactCount,
    }
  })
  return { items, total, note: desktopVideoArchiveNote }
}
