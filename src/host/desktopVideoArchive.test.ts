import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { PaipiangeDatabase } from './storage/database'
import { listDesktopVideoArchive, desktopVideoArchiveNote } from './desktopVideoArchive'
import { VideoProjectRepository } from './storage/videoProjectRepository'

const temporaryRoots: string[] = []

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

async function openDatabase() {
  const root = mkdtempSync(join(tmpdir(), 'paipiange-archive-'))
  temporaryRoots.push(root)
  const storage = await PaipiangeDatabase.open({ dataRoot: root })
  return storage
}

function insertAsset(db: Database.Database, id: string, name: string, deletedAt: string | null = null) {
  db.prepare(`
    INSERT INTO assets (id, kind, name, mime_type, relative_path, size_bytes, tags_json, created_at, deleted_at)
    VALUES (?, 'file', ?, 'video/mp4', ?, 1024, '[]', '2026-01-01T00:00:00.000Z', ?)
  `).run(id, name, `exports/${id}.mp4`, deletedAt)
}

describe('desktop video project archive', () => {
  it('lists archived and active projects with managed assets only', async () => {
    const storage = await openDatabase()
    try {
      const repo = new VideoProjectRepository(storage.db)
      const project = repo.createProject({ id: 'proj-1', title: '虚构历史视频', pipeline: 'openmontage-v1', engineCommit: 'abc', status: 'succeeded' })
      repo.archiveProject(project.id, project.revision)
      insertAsset(storage.db, 'asset-1', '虚构成片.mp4')
      insertAsset(storage.db, 'asset-deleted', '已删除.mp4', '2026-01-02T00:00:00.000Z')
      repo.createArtifact({
        projectId: project.id,
        stageKey: 'compose',
        type: 'final_video',
        relativePath: 'exports/asset-1.mp4',
        sha256: 'a'.repeat(64),
        mime: 'video/mp4',
        assetId: 'asset-1',
      })
      repo.createArtifact({
        projectId: project.id,
        stageKey: 'compose',
        type: 'draft',
        relativePath: 'work/draft.json',
        sha256: 'b'.repeat(64),
        mime: 'application/json',
      })
      repo.createArtifact({
        projectId: project.id,
        stageKey: 'compose',
        type: 'preview',
        relativePath: 'exports/asset-deleted.mp4',
        sha256: 'c'.repeat(64),
        mime: 'video/mp4',
        assetId: 'asset-deleted',
      })
      const result = listDesktopVideoArchive(storage.db)
      expect(result.total).toBe(1)
      expect(result.note).toBe(desktopVideoArchiveNote)
      expect(result.items[0]).toMatchObject({
        id: 'proj-1',
        title: '虚构历史视频',
        status: 'succeeded',
        unmanagedArtifactCount: 2,
      })
      expect(result.items[0].archivedAt).toBeTruthy()
      expect(result.items[0].assets).toHaveLength(1)
      expect(result.items[0].assets[0]).toMatchObject({ assetId: 'asset-1', name: '虚构成片.mp4', type: 'final_video' })
    } finally {
      storage.close()
    }
  })

  it('returns an empty list with explanation when no projects exist', async () => {
    const storage = await openDatabase()
    try {
      expect(listDesktopVideoArchive(storage.db)).toEqual({ items: [], total: 0, note: desktopVideoArchiveNote })
    } finally {
      storage.close()
    }
  })
})
