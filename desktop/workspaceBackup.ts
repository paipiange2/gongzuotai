import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type Database from 'better-sqlite3'
import { getSchemaVersion, latestSchemaVersion, migrateDatabase } from '../src/host/storage/migrations'
import { loadBetterSqlite3 } from '../src/host/storage/nativeBinding'
import type { PaipiangeDatabase } from '../src/host/storage/database'
import { ensureProjectSchema } from '../src/host/storage/projectRepository'
import { sanitizePortableSetting, scrubDatabaseContent } from '../src/host/storage/secretScrub'

const Sqlite = loadBetterSqlite3() as typeof Database
const database = 'paipiange.sqlite'
const inventory = 'paipiange-backup.json'
const included = ['media', 'articles', 'exports'] as const
const maxEntries = 100_000
const maxManifestBytes = 32 * 1024 * 1024
const portableSettings = ['builtin_content_version', 'couple_comic_assets_version', 'home.carousel', 'comic.prefs', 'ecom.products', 'backup.policy', 'textgen']
const ownBundle = { format: 'paipiange-workspace', version: 1 } as const
const recoveryMessage = '从备份恢复，请核对原任务结果后手动继续'

export class WorkspaceBackupError extends Error {}

type Entry = { name: string; bytes: number; sha256: string }
type Manifest = typeof ownBundle & { schema: number; files: Entry[] }

function inside(root: string, path: string) {
  const rel = relative(root, path)
  return !rel || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

function safeName(name: string) {
  if (name === database) return true
  const parts = name.split('/')
  return name.length <= 460 && parts.length > 1 && included.some((root) => root === parts[0]) && parts.every((part) =>
    !!part && !/[\x00-\x1f\\:*?"<>|]/.test(part) && !/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))
}

async function plainPath(root: string, name: string) {
  let current = root
  const parts = name.split('/')
  for (const [index, part] of parts.entries()) {
    current = join(current, part)
    const info = await lstat(current)
    if (info.isSymbolicLink() || (index < parts.length - 1 ? !info.isDirectory() : !info.isFile())) throw new WorkspaceBackupError('备份不支持链接或特殊文件')
  }
  return current
}

async function fingerprint(root: string, name: string, signal?: AbortSignal, expectedBytes?: number): Promise<Entry> {
  const source = await plainPath(root, name)
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(source, { signal })) {
    bytes += chunk.length
    if (expectedBytes !== undefined && bytes > expectedBytes) throw new WorkspaceBackupError('备份文件大小与清单不符')
    hash.update(chunk)
  }
  return { name, bytes, sha256: hash.digest('hex') }
}

async function copyAndFingerprint(root: string, target: string, name: string, signal?: AbortSignal, expectedBytes?: number): Promise<Entry> {
  const source = await plainPath(root, name)
  await mkdir(dirname(join(target, name)), { recursive: true })
  const destination = await open(join(target, name), 'wx', 0o600)
  const hash = createHash('sha256')
  let bytes = 0
  try {
    for await (const chunk of createReadStream(source, { signal })) {
      bytes += chunk.length
      if (expectedBytes !== undefined && bytes > expectedBytes) throw new WorkspaceBackupError('备份文件大小与清单不符')
      hash.update(chunk)
      let offset = 0
      while (offset < chunk.length) offset += (await destination.write(chunk, offset)).bytesWritten
    }
    await destination.sync()
    return { name, bytes, sha256: hash.digest('hex') }
  } finally { await destination.close() }
}

async function filesBelow(root: string, name: string, out: string[], signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  for (const item of await readdir(join(root, name), { withFileTypes: true })) {
    const child = `${name}/${item.name}`
    if (!safeName(child)) throw new WorkspaceBackupError('作品目录含不受支持的文件名')
    if (item.isDirectory()) await filesBelow(root, child, out, signal)
    else if (item.isFile()) {
      if (out.length >= maxEntries) throw new WorkspaceBackupError('备份文件数量超出上限')
      out.push(child)
    } else throw new WorkspaceBackupError('作品目录含链接或特殊文件')
  }
}

function schemaObjects(db: Database.Database) {
  return db.prepare("SELECT type, name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()
}

function checkDatabase(db: Database.Database, files?: Map<string, Entry>) {
  db.pragma('trusted_schema = OFF')
  const version = getSchemaVersion(db)
  if (version < 1 || version > latestSchemaVersion) throw new WorkspaceBackupError('备份数据库版本不受支持')
  const expected = new Sqlite(':memory:')
  try {
    migrateDatabase(expected, version)
    ensureProjectSchema(expected)
    if (JSON.stringify(schemaObjects(db)) !== JSON.stringify(schemaObjects(expected))) throw new WorkspaceBackupError('备份数据库结构与工作台不匹配')
  } finally { expected.close() }
  if (db.pragma('integrity_check', { simple: true }) !== 'ok' || (db.pragma('foreign_key_check') as unknown[]).length) throw new WorkspaceBackupError('备份数据库完整性校验失败')
  if (!files) return
  const assets = db.prepare('SELECT relative_path, size_bytes FROM assets WHERE deleted_at IS NULL').iterate() as Iterable<{ relative_path: string; size_bytes: number }>
  for (const asset of assets) {
    const entry = files.get(asset.relative_path)
    if (!entry || entry.bytes !== asset.size_bytes) throw new WorkspaceBackupError('备份缺少素材或素材大小不一致')
  }
}

function prepareDatabase(path: string, files: Map<string, Entry> | undefined, restoring: boolean) {
  const db = new Sqlite(path, { fileMustExist: true })
  try {
    checkDatabase(db, files)
    db.pragma('journal_mode = DELETE')
    db.pragma('secure_delete = ON')
    db.transaction(() => {
      const rows = db.prepare(`SELECT key, value_json FROM app_settings WHERE key IN (${portableSettings.map(() => '?').join(',')})`).all(...portableSettings) as Array<{ key: string; value_json: string }>
      db.prepare('DELETE FROM app_settings').run()
      const insertSetting = db.prepare('INSERT INTO app_settings(key, value_json, updated_at) VALUES (?, ?, ?)')
      const now = new Date().toISOString()
      for (const row of rows) {
        try {
          const sanitized = sanitizePortableSetting(row.key, JSON.parse(row.value_json))
          if (sanitized === undefined) continue
          const text = JSON.stringify(sanitized)
          if (text.length <= 1024 * 1024) insertSetting.run(row.key, text, now)
        } catch { /* skip malformed portable setting */ }
      }
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='video_engine_configs' AND type='table'").get()) db.exec('DELETE FROM video_engine_configs')
      scrubDatabaseContent(db)
      if (!restoring) return
      db.prepare("UPDATE tasks SET status='paused', error_code='backup_restored', error_message=? WHERE status IN ('queued','running')").run(recoveryMessage)
      if (getSchemaVersion(db) >= 17) {
        db.exec("UPDATE gzh_schedules SET status='paused' WHERE status='active'; UPDATE gzh_schedule_runs SET status='cancelled' WHERE status IN ('queued','running');")
      }
    })()
    db.exec('VACUUM')
  } finally { db.close() }
}

async function removeTemporary(parent: string, target: string) {
  // Re-check the absolute boundary before removing an owned temporary tree.
  const base = resolve(parent)
  if (dirname(resolve(target)) !== base || !/^\.paipiange-(?:export|import)-[\da-f-]{36}$/i.test(relative(base, target))) throw new WorkspaceBackupError('备份临时目录无效')
  const info = await lstat(target).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; return undefined })
  if (info?.isDirectory() && !info.isSymbolicLink() && inside(await realpath(base), await realpath(target))) await rm(target, { recursive: true, force: true })
}

export async function exportWorkspace(storage: PaipiangeDatabase, selected: string, profile: string, signal?: AbortSignal) {
  ensureProjectSchema(storage.db)
  const parent = await realpath(selected)
  if (inside(await realpath(profile), parent)) throw new WorkspaceBackupError('请选择工作台数据目录以外的位置')
  const id = randomUUID()
  const title = `paipiange-${new Date().toISOString().slice(0, 10)}-${id.slice(0, 8)}.paipiange-backup`
  const temp = join(parent, `.paipiange-export-${id}`)
  await mkdir(temp)
  try {
    await storage.db.backup(join(temp, database), { progress: () => { signal?.throwIfAborted(); return 100 } })
    prepareDatabase(join(temp, database), undefined, false)
    const entries = [await fingerprint(temp, database, signal)]
    const names: string[] = []
    const root = await realpath(storage.paths.root)
    for (const area of included) {
      const info = await lstat(join(root, area))
      if (!info.isDirectory() || info.isSymbolicLink()) throw new WorkspaceBackupError('作品目录不能使用链接')
      await filesBelow(root, area, names, signal)
    }
    for (const name of names.sort()) entries.push(await copyAndFingerprint(root, temp, name, signal))
    const exported = new Sqlite(join(temp, database), { readonly: true, fileMustExist: true })
    try { checkDatabase(exported, new Map(entries.map((entry) => [entry.name, entry]))) } finally { exported.close() }
    const manifest: Manifest = { ...ownBundle, schema: latestSchemaVersion, files: entries }
    await writeFile(join(temp, inventory), JSON.stringify(manifest), { flag: 'wx', mode: 0o600, flush: true })
    signal?.throwIfAborted()
    await rename(temp, join(parent, title))
    return { name: title, files: entries.length, bytes: entries.reduce((sum, file) => sum + file.bytes, 0) }
  } catch (error) { await removeTemporary(parent, temp); throw error }
}

async function readManifest(root: string): Promise<Manifest> {
  const path = await plainPath(root, inventory)
  if ((await lstat(path)).size > maxManifestBytes) throw new WorkspaceBackupError('备份清单超过大小上限')
  let value: Manifest
  try { value = JSON.parse(await readFile(path, 'utf8')) as Manifest } catch { throw new WorkspaceBackupError('备份清单不是有效的 JSON') }
  if (!value || value.format !== ownBundle.format || value.version !== ownBundle.version || !Number.isInteger(value.schema) || value.schema < 1 || value.schema > latestSchemaVersion || !Array.isArray(value.files) || value.files.length < 1 || value.files.length > maxEntries + 1) throw new WorkspaceBackupError('不是受支持的工作台备份')
  const seen = new Set<string>()
  for (const file of value.files) {
    if (!file || typeof file.name !== 'string' || !safeName(file.name) || !Number.isSafeInteger(file.bytes) || file.bytes < 0 || typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new WorkspaceBackupError('备份文件清单无效')
    const key = file.name.normalize('NFC').toLowerCase()
    if (seen.has(key)) throw new WorkspaceBackupError('备份中存在重名文件')
    seen.add(key)
  }
  if (!value.files.some((entry) => entry.name === database)) throw new WorkspaceBackupError('备份中没有数据库')
  return value
}

const pendingName = 'workspace-restore-pending'
const savedName = 'workspace-before-restore.txt'
const exists = async (path: string) => !!await lstat(path).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; return undefined })

export async function stageRestore(selected: string, profile: string, signal?: AbortSignal) {
  const root = await realpath(selected)
  const pending = join(profile, pendingName)
  if (inside(await realpath(profile), root) || await exists(pending)) throw new WorkspaceBackupError('已有待恢复的工作区，或备份在工作台数据目录内')
  const manifest = await readManifest(root)
  const id = randomUUID()
  const temp = join(profile, `.paipiange-import-${id}`)
  const next = join(temp, 'incoming')
  await mkdir(temp)
  try {
    await mkdir(next)
    const files = new Map<string, Entry>()
    for (const file of manifest.files) {
      const copy = await copyAndFingerprint(root, next, file.name, signal, file.bytes)
      if (copy.bytes !== file.bytes || copy.sha256 !== file.sha256) throw new WorkspaceBackupError('备份校验失败，当前数据没有变更')
      files.set(file.name, file)
    }
    const imported = new Sqlite(join(next, database), { readonly: true, fileMustExist: true })
    try { if (getSchemaVersion(imported) !== manifest.schema) throw new WorkspaceBackupError('备份版本与清单不符') } finally { imported.close() }
    prepareDatabase(join(next, database), files, true)
    await writeFile(join(temp, savedName), id, { flag: 'wx', flush: true })
    signal?.throwIfAborted()
    await rename(temp, pending)
    return { files: files.size }
  } catch (error) { await removeTemporary(profile, temp); throw error }
}

export async function switchWorkspace(workspace: string) {
  const profile = dirname(workspace)
  const pending = join(profile, pendingName)
  if (!await exists(pending)) return
  const id = await readFile(join(pending, savedName), 'utf8')
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new WorkspaceBackupError('恢复记录无效')
  const original = join(profile, `workspace-before-restore-${id}`)
  const incoming = join(pending, 'incoming')
  const rejected = join(profile, `workspace-restore-rejected-${id}`)
  if (await exists(rejected)) {
    if (!await exists(workspace) && await exists(original)) await rename(original, workspace)
    await rename(pending, join(profile, `workspace-restore-abandoned-${id}`))
    return
  }
  if (await exists(incoming)) {
    if (!await exists(original)) await rename(workspace, original)
    await rename(incoming, workspace)
  } else if (!await exists(workspace) || !await exists(original)) throw new WorkspaceBackupError('恢复记录与工作区状态不一致')
  return {
    async complete() { await rename(pending, join(profile, `workspace-restore-complete-${id}`)) },
    async rollback() {
      await rename(workspace, rejected)
      await rename(original, workspace)
      await rename(pending, join(profile, `workspace-restore-abandoned-${id}`))
    },
  }
}
