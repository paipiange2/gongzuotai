import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

export interface WorkbenchProject {
  id: string
  name: string
  description: string
  lastCreationId: string | null
  itemCount: number
  createdAt: string
  updatedAt: string
}

interface ProjectRow {
  id: string
  name: string
  description: string
  last_creation_id: string | null
  item_count: number
  created_at: string
  updated_at: string
}

const mapProject = (row: ProjectRow): WorkbenchProject => ({
  id: row.id,
  name: row.name,
  description: row.description,
  lastCreationId: row.last_creation_id,
  itemCount: row.item_count,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export class ProjectRepository {
  constructor(private readonly db: Database.Database) {
    ensureProjectSchema(db)
  }

  list(): WorkbenchProject[] {
    return (this.db.prepare(`
      SELECT p.*, COUNT(i.creation_id) AS item_count
      FROM workbench_projects p
      LEFT JOIN workbench_project_items i ON i.project_id = p.id
      GROUP BY p.id
      ORDER BY p.updated_at DESC, p.id ASC
    `).all() as ProjectRow[]).map(mapProject)
  }

  create(name: string, description = ''): WorkbenchProject {
    const cleanName = name.trim().slice(0, 120)
    if (!cleanName) throw new Error('项目名称不能为空')
    const now = new Date().toISOString()
    const row: ProjectRow = {
      id: randomUUID(), name: cleanName, description: description.trim().slice(0, 500),
      last_creation_id: null, item_count: 0, created_at: now, updated_at: now,
    }
    this.db.prepare(`
      INSERT INTO workbench_projects(id, name, description, last_creation_id, created_at, updated_at)
      VALUES(@id, @name, @description, NULL, @createdAt, @updatedAt)
    `).run({ ...row, createdAt: now, updatedAt: now })
    return mapProject(row)
  }

  get(id: string): WorkbenchProject | null {
    const row = this.db.prepare(`
      SELECT p.*, COUNT(i.creation_id) AS item_count
      FROM workbench_projects p
      LEFT JOIN workbench_project_items i ON i.project_id = p.id
      WHERE p.id = ?
      GROUP BY p.id
    `).get(id) as ProjectRow | undefined
    return row ? mapProject(row) : null
  }

  addCreation(projectId: string, creationId: string): WorkbenchProject | null {
    if (!this.get(projectId)) return null
    if (!this.db.prepare('SELECT id FROM creations WHERE id = ? AND deleted_at IS NULL').get(creationId)) throw new Error('创作记录不存在')
    const now = new Date().toISOString()
    this.db.transaction(() => {
      this.db.prepare(`
        INSERT INTO workbench_project_items(project_id, creation_id, added_at) VALUES(?, ?, ?)
        ON CONFLICT(project_id, creation_id) DO NOTHING
      `).run(projectId, creationId, now)
      this.db.prepare('UPDATE workbench_projects SET last_creation_id = ?, updated_at = ? WHERE id = ?').run(creationId, now, projectId)
    })()
    return this.get(projectId)
  }

  markLast(projectId: string, creationId: string): WorkbenchProject | null {
    if (!this.get(projectId)) return null
    const now = new Date().toISOString()
    this.db.prepare('UPDATE workbench_projects SET last_creation_id = ?, updated_at = ? WHERE id = ?').run(creationId, now, projectId)
    return this.get(projectId)
  }
}

export function ensureProjectSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workbench_projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      last_creation_id TEXT REFERENCES creations(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workbench_project_items (
      project_id TEXT NOT NULL REFERENCES workbench_projects(id) ON DELETE CASCADE,
      creation_id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE,
      added_at TEXT NOT NULL,
      PRIMARY KEY (project_id, creation_id)
    );
    CREATE INDEX IF NOT EXISTS idx_workbench_projects_updated ON workbench_projects(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_workbench_project_items_creation ON workbench_project_items(creation_id);
  `)
}
