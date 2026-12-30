import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, open, readdir, realpath, rename, rm, statfs, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type Database from 'better-sqlite3'
import { loadBetterSqlite3 } from '../src/host/storage/nativeBinding'
import { getSchemaVersion, latestSchemaVersion } from '../src/host/storage/migrations'
import { PaipiangeDatabase } from '../src/host/storage/database'
import { storagePathsAt } from '../src/host/storage/paths'
import { ensureProjectSchema } from '../src/host/storage/projectRepository'
import { WorkspaceBackupError } from './workspaceBackup'

const Sqlite = loadBetterSqlite3() as typeof Database
const database = 'paipiange.sqlite'
const pendingName = 'workspace-restore-pending'
const savedName = 'workspace-before-restore.txt'
const areas = ['media', 'articles', 'exports'] as const
const portableSettings = ['builtin_content_version', 'couple_comic_assets_version', 'home.carousel', 'comic.prefs', 'ecom.products', 'backup.policy'] as const
const protectedKeys = ['textgen', 'backends', 'imagegen.llm', 'imagegen.comfyui', 'channel.wechat', 'channel.wechat.accounts', 'redfox.config', 'comic.storydiffusion', 'diehao.mcpKey', 'gzh.browser.readonly.auth']
const userTables = ['creations', 'assets', 'tasks', 'publish_items', 'storybooks', 'comic_projects', 'gzh_projects', 'video_projects', 'graphic_sessions', 'projects']

async function info(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined
    throw error
  })
}

function safeParts(relativePath: string): string[] | undefined {
  if (typeof relativePath !== 'string' || relativePath.length > 460) return
  const parts = relativePath.split(/[\\/]/)
  if (parts.length < 2 || !areas.includes(parts[0] as typeof areas[number])) return
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\x00-\x1f\\:*?"<>|]/.test(part) || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) return
  return parts
}

async function plainFile(root: string, parts: string[]) {
  let current = root
  for (const [index, part] of parts.entries()) {
    current = join(current, part)
    const item = await info(current)
    if (!item || item.isSymbolicLink()) return
    if (index === parts.length - 1) return item.isFile() ? item : undefined
    if (!item.isDirectory()) return
  }
}

async function copyVerified(source: string, destination: string, expectedBytes: number, signal?: AbortSignal) {
  const item = await lstat(source)
  if (!item.isFile() || item.isSymbolicLink()) throw new WorkspaceBackupError('旧版素材文件不可读取')
  if (item.size !== expectedBytes) throw new WorkspaceBackupError('旧版素材大小与数据库记录不一致，请先核对旧版数据')
  await mkdir(dirname(destination), { recursive: true })
  const target = await open(destination, 'wx', 0o600)
  const hash = createHash('sha256')
  let bytes = 0
  try {
    for await (const chunk of createReadStream(source, { signal })) {
      bytes += chunk.length
      if (bytes > expectedBytes) throw new WorkspaceBackupError('旧版素材在导入时发生变化，请先正常退出旧版再重试')
      hash.update(chunk)
      let offset = 0
      while (offset < chunk.length) offset += (await target.write(chunk, offset)).bytesWritten
    }
    await target.sync()
  } finally { await target.close() }
  if (bytes !== expectedBytes) throw new WorkspaceBackupError('旧版素材大小与数据库记录不一致，请先核对旧版数据')
  return { bytes, sha256: hash.digest('hex') }
}

async function tableExists(db: Database.Database, name: string) {
  return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name)
}

async function assertEmptyTarget(storage: PaipiangeDatabase, profile: string) {
  if (await info(join(profile, pendingName))) throw new WorkspaceBackupError('已有待恢复或待导入的工作区，请先重启完成切换')
  const db = storage.db
  for (const table of userTables) {
    if (!(await tableExists(db, table))) continue
    if (Number(db.prepare(`SELECT count(*) FROM ${table}`).pluck().get()) > 0) throw new WorkspaceBackupError('目标工作区已有作品、项目或任务，只允许导入空目标')
  }
  if (await tableExists(db, 'templates')) {
    if (Number(db.prepare('SELECT count(*) FROM templates WHERE is_builtin = 0').pluck().get()) > 0) throw new WorkspaceBackupError('目标工作区已有自定义模板，只允许导入空目标')
  }
}

const secretKey = /^(?:api[-_]?key|apikey|token|access[-_]?token|refresh[-_]?token|secret|client[-_]?secret|app[-_]?secret|appsecret|password|passwd|authorization|cookie|mcp[-_]?key|mcpkey|region[-_]?key)$/i

function scrub(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1[凭据已移除]@')
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [凭据已移除]')
      .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, '[凭据已移除]')
  }
  if (Array.isArray(value)) return value.map(scrub)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = secretKey.test(key) ? '[凭据已移除]' : scrub(item)
    }
    return out
  }
  return value
}

function scrubJsonText(text: string) {
  try {
    const parsed = JSON.parse(text)
    const next = scrub(parsed)
    const serialized = JSON.stringify(next)
    return serialized === JSON.stringify(parsed) ? text : serialized
  } catch {
    return typeof scrub(text) === 'string' ? scrub(text) as string : text
  }
}

/** Stage a read-only legacy database + managed assets for a later restart switch. */
export async function stageLegacyImport(selected: string, profile: string, storage: PaipiangeDatabase, signal?: AbortSignal) {
  const [root, destination] = await Promise.all([realpath(selected), realpath(profile)])
  const relation = relative(destination, root)
  if (!relation || (!isAbsolute(relation) && relation !== '..' && !relation.startsWith(`..${sep}`))) {
    throw new WorkspaceBackupError('请选择独立版数据目录以外的旧版工作台目录')
  }
  await assertEmptyTarget(storage, destination)
  const source = await info(join(root, database))
  if (!source || !source.isFile() || source.isSymbolicLink()) throw new WorkspaceBackupError('目录中没有可读取的 paipiange.sqlite')
  const wal = await info(`${join(root, database)}-wal`)
  const shm = await info(`${join(root, database)}-shm`)
  if ((wal && (!wal.isFile() || wal.isSymbolicLink() || !shm?.isFile() || shm.isSymbolicLink())) || (shm && (!shm.isFile() || shm.isSymbolicLink()))) throw new WorkspaceBackupError('旧库的事务文件不完整，请先在旧版中正常退出再导入')
  if (await info(`${join(root, database)}-journal`)) throw new WorkspaceBackupError('旧库有未清理的事务，请先在旧版中正常退出再导入')
  const space = await statfs(destination)
  if (space.bavail * space.bsize < source.size) throw new WorkspaceBackupError('磁盘空间不足，无法准备导入')
  const id = randomUUID()
  const scratch = join(destination, `.paipiange-legacy-${id}`)
  const temp = join(destination, `.paipiange-import-${id}`)
  const next = join(temp, 'incoming')
  let sourceDb: Database.Database | undefined
  let staged: PaipiangeDatabase | undefined
  try {
    await mkdir(scratch)
    await mkdir(next, { recursive: true })
    // Copy the database and sidecars into an isolated scratch directory so the legacy files stay untouched.
    await copyFile(join(root, database), join(scratch, database))
    if (wal && shm) {
      await copyFile(`${join(root, database)}-wal`, join(scratch, `${database}-wal`))
      await copyFile(`${join(root, database)}-shm`, join(scratch, `${database}-shm`))
    }
    sourceDb = new Sqlite(join(scratch, database), { fileMustExist: true, timeout: 1000 })
    sourceDb.pragma('trusted_schema = OFF')
    sourceDb.pragma('query_only = ON')
    signal?.throwIfAborted()
    const schema = getSchemaVersion(sourceDb)
    if (schema < 1 || schema > latestSchemaVersion) throw new WorkspaceBackupError('旧数据库版本不受支持')
    const tables = new Set((sourceDb.pragma('table_list') as Array<{ name: string; type: string }>).filter((row) => row.type === 'table').map((row) => row.name))
    if (!['creations', 'assets', 'tasks', 'app_settings'].every((table) => tables.has(table))) throw new WorkspaceBackupError('所选数据库不是可识别的工作台数据库')
    if (sourceDb.pragma('quick_check(1)', { simple: true }) !== 'ok') throw new WorkspaceBackupError('旧数据库完整性校验失败')
    sourceDb.pragma('foreign_keys = ON')
    if ((sourceDb.pragma('foreign_key_check') as unknown[]).length) throw new WorkspaceBackupError('旧数据库关联记录不完整，无法导入')
    const assets = sourceDb.prepare('SELECT relative_path, size_bytes FROM assets WHERE deleted_at IS NULL LIMIT 100001').all() as Array<{ relative_path: string; size_bytes: number }>
    if (assets.length > 100_000) throw new WorkspaceBackupError('旧库素材超过单次导入上限')
    let managed = 0, external = 0, missing = 0, changed = 0, copiedBytes = 0
    const copied = new Set<string>()
    for (const asset of assets) {
      signal?.throwIfAborted()
      const parts = typeof asset.relative_path === 'string' ? safeParts(asset.relative_path) : undefined
      if (!parts) { external++; continue }
      const name = parts.join('/')
      if (copied.has(name)) { managed++; continue }
      const file = await plainFile(root, parts)
      if (!file) { missing++; continue }
      if (!Number.isSafeInteger(asset.size_bytes) || file.size !== asset.size_bytes) { changed++; continue }
      const receipt = await copyVerified(join(root, ...parts), join(next, ...parts), asset.size_bytes, signal)
      copied.add(name)
      managed++
      copiedBytes += receipt.bytes
    }
    if (missing || changed) throw new WorkspaceBackupError(`旧版素材不完整（缺失 ${missing} 项，大小不符 ${changed} 项），请先核对旧版数据`)
    // Snapshot committed records from the scratch copy.
    await sourceDb.backup(join(next, database))
    sourceDb.close()
    sourceDb = undefined
    signal?.throwIfAborted()

    staged = await PaipiangeDatabase.open({ paths: storagePathsAt(next), seedBuiltin: true, checkOnOpen: true })
    ensureProjectSchema(staged.db)
    const db = staged.db
    db.pragma('foreign_keys = ON')
    db.pragma('secure_delete = ON')
    const migratedSettings: Array<[string, string]> = []
    const settingRows = db.prepare(`SELECT key, value_json FROM app_settings WHERE key IN (${[...portableSettings, 'textgen'].map(() => '?').join(',')})`).all(...portableSettings, 'textgen') as Array<{ key: string; value_json: string }>
    for (const row of settingRows) {
      try {
        let parsed = JSON.parse(row.value_json)
        if (row.key === 'textgen') {
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue
          const value = parsed as Record<string, unknown>
          parsed = {
            provider: typeof value.provider === 'string' ? value.provider.slice(0, 100) : undefined,
            model: typeof value.model === 'string' ? value.model.slice(0, 200) : undefined,
          }
        }
        if (row.key === 'comic.prefs' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          delete (parsed as Record<string, unknown>).apiKey
          delete (parsed as Record<string, unknown>).token
        }
        parsed = scrub(parsed)
        const text = JSON.stringify(parsed)
        if (text.length > 1024 * 1024) continue
        migratedSettings.push([row.key, text])
      } catch { /* skip malformed non-sensitive setting */ }
    }
    const linkedSettings = Number(db.prepare(`SELECT count(*) FROM app_settings WHERE key IN (${protectedKeys.map(() => '?').join(',')}) AND key NOT IN (${[...portableSettings, 'textgen'].map(() => '?').join(',')})`).pluck().get(...protectedKeys, ...portableSettings, 'textgen'))
    const now = new Date().toISOString()
    db.transaction(() => {
      db.prepare('DELETE FROM app_settings').run()
      const insert = db.prepare('INSERT INTO app_settings(key, value_json, updated_at) VALUES (?, ?, ?)')
      for (const [key, value] of migratedSettings) insert.run(key, value, now)
      const taskCols = new Set((db.pragma('table_info(tasks)') as Array<{ name: string }>).map((column) => column.name))
      const assignments = ["status='paused'", "error_code='legacy_import'", "error_message='旧版数据已导入，请核对原任务结果后手动继续'"]
      if (taskCols.has('queue_payload_json')) assignments.push('queue_payload_json=NULL')
      if (taskCols.has('heartbeat_at')) assignments.push('heartbeat_at=NULL')
      db.prepare(`UPDATE tasks SET ${assignments.join(', ')} WHERE status IN ('queued','running')`).run()
      if (tables.has('gzh_schedules') && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='gzh_schedules'").get()) db.exec("UPDATE gzh_schedules SET status='paused' WHERE status='active'")
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='gzh_schedule_runs'").get()) db.exec("UPDATE gzh_schedule_runs SET status='cancelled' WHERE status IN ('queued','running')")
      // Remove secret-shaped values and URL credentials from persisted JSON columns.
      const allTables = (db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map((row) => row.name)
      for (const table of allTables) {
        if (table === 'app_settings') continue
        const columns = (db.pragma(`table_info(${table})`) as Array<{ name: string; type: string }>).filter((column) => /_json$/i.test(column.name) || /json$/i.test(column.type))
        if (!columns.length) continue
        const names = columns.map((column) => column.name)
        const rows = db.prepare(`SELECT rowid AS __rowid, ${names.map((name) => `"${name}"`).join(', ')} FROM "${table}"`).iterate() as Iterable<Record<string, unknown>>
        const updates: Array<{ rowid: unknown; values: unknown[] }> = []
        for (const row of rows) {
          let changedRow = false
          const values = names.map((name) => {
            const value = row[name]
            if (typeof value !== 'string') return value
            const cleaned = scrubJsonText(value)
            if (cleaned !== value) changedRow = true
            return cleaned
          })
          if (changedRow) updates.push({ rowid: row.__rowid, values })
        }
        if (updates.length) {
          const statement = db.prepare(`UPDATE "${table}" SET ${names.map((name) => `"${name}" = ?`).join(', ')} WHERE rowid = ?`)
          for (const update of updates) statement.run(...update.values, update.rowid)
        }
      }
    })()
    if (db.pragma('integrity_check', { simple: true }) !== 'ok' || (db.pragma('foreign_key_check') as unknown[]).length) throw new WorkspaceBackupError('导入后的数据库校验失败，未切换工作区')
    db.pragma('journal_mode = DELETE')
    db.exec('VACUUM')
    const records: Record<string, number> = {}
    for (const table of ['creations', 'creation_revisions', 'templates', 'storybooks', 'comic_projects', 'gzh_projects', 'video_projects', 'tasks']) {
      if (await tableExists(db, table)) records[table] = Number(db.prepare(`SELECT count(*) FROM ${table}`).pluck().get())
    }
    const protectedExcluded = linkedSettings
    staged.close()
    staged = undefined
    // Remove migration snapshots that may contain old settings before switching.
    for (const name of await readdir(join(next, 'backups')).catch(() => [] as string[])) await rm(join(next, 'backups', name), { recursive: true, force: true })
    for (const suffix of ['-wal', '-shm', '-journal']) await rm(join(next, `${database}${suffix}`), { force: true })
    await writeFile(join(temp, savedName), id, { flag: 'wx', flush: true })
    signal?.throwIfAborted()
    await rename(temp, join(destination, pendingName))
    return { schema, records, files: managed, bytes: copiedBytes, externalAssets: external, protectedSettingsExcluded: protectedExcluded, settingsMigrated: migratedSettings.length, pendingRestart: true }
  } catch (error) {
    try { staged?.close() } catch { /* ignore */ }
    try { sourceDb?.close() } catch { /* ignore */ }
    await rm(temp, { recursive: true, force: true }).catch(() => {})
    throw error
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}
