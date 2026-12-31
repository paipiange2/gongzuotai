import { copyFile, lstat, mkdtemp, realpath, rm, statfs } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type Database from 'better-sqlite3'
import { loadBetterSqlite3 } from '../src/host/storage/nativeBinding'
import { getSchemaVersion, latestSchemaVersion } from '../src/host/storage/migrations'
import { WorkspaceBackupError } from './workspaceBackup'

const Sqlite = loadBetterSqlite3() as typeof Database
const names = ['creations', 'creation_revisions', 'templates', 'storybooks', 'comic_projects', 'gzh_projects', 'video_projects', 'tasks'] as const

async function info(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined
    throw error
  })
}

async function managedFile(root: string, parts: string[]) {
  let path = root
  for (const [index, part] of parts.entries()) {
    path = join(path, part)
    const item = await info(path)
    if (!item || item.isSymbolicLink()) return
    if (index === parts.length - 1) return item.isFile() ? item : undefined
    if (!item.isDirectory()) return
  }
}

/** Inspect only the selected Paipiange data directory. No record contents or paths in the receipt. */
export async function inspectLegacyWorkspace(selected: string, profile: string, signal?: AbortSignal) {
  const [root, destination] = await Promise.all([realpath(selected), realpath(profile)])
  const relation = relative(destination, root)
  if (!relation || (!isAbsolute(relation) && relation !== '..' && !relation.startsWith(`..${sep}`))) {
    throw new WorkspaceBackupError('请选择独立版数据目录以外的旧版工作台目录')
  }
  const path = join(root, 'paipiange.sqlite')
  const source = await managedFile(root, ['paipiange.sqlite'])
  if (!source) throw new WorkspaceBackupError('目录中没有可读取的 paipiange.sqlite')
  const wal = await info(`${path}-wal`)
  const shm = await info(`${path}-shm`)
  if ((wal && (!wal.isFile() || wal.isSymbolicLink() || !shm?.isFile() || shm.isSymbolicLink())) || (shm && (!shm.isFile() || shm.isSymbolicLink()))) {
    throw new WorkspaceBackupError('旧库的事务文件不完整，请先在旧版中正常退出再预检')
  }
  if (await info(`${path}-journal`)) throw new WorkspaceBackupError('旧库有未清理的事务，请先在旧版中正常退出再预检')
  // A read-only open can still create WAL sidecars. Use an isolated copy when none exist.
  const scratch = !wal && !shm ? await mkdtemp(join(destination, '.paipiange-inspect-')) : undefined
  let close: (() => void) | undefined
  try {
    const readable = scratch ? join(scratch, 'paipiange.sqlite') : path
    if (scratch) {
      const space = await statfs(destination)
      if (space.bavail * space.bsize < source.size) throw new WorkspaceBackupError('磁盘空间不足，无法建立预检所需的临时副本')
      await copyFile(path, readable)
    }
    const sourceDb = new Sqlite(readable, { readonly: true, fileMustExist: true, timeout: 1000 })
    close = () => sourceDb.close()
    signal?.throwIfAborted()
    sourceDb.pragma('trusted_schema = OFF')
    sourceDb.pragma('query_only = ON')
    const snapshot = sourceDb.transaction(() => {
      const schema = getSchemaVersion(sourceDb)
      if (schema < 1 || schema > latestSchemaVersion) throw new WorkspaceBackupError('旧数据库版本不受支持')
      const tables = new Set((sourceDb.pragma('table_list') as Array<{ name: string; type: string }>).filter((row) => row.type === 'table').map((row) => row.name))
      if (!['creations', 'assets', 'tasks', 'app_settings'].every((table) => tables.has(table))) throw new WorkspaceBackupError('所选数据库不是可识别的工作台数据库')
      if (sourceDb.pragma('quick_check(1)', { simple: true }) !== 'ok') throw new WorkspaceBackupError('旧数据库完整性校验失败')
      const records = Object.fromEntries(names.filter((name) => tables.has(name)).map((name) => [name,
        sourceDb.prepare(`SELECT count(*) FROM ${name}`).pluck().get() as number]))
      const assets = sourceDb.prepare('SELECT relative_path, size_bytes FROM assets WHERE deleted_at IS NULL LIMIT 100001').all() as Array<{ relative_path: string; size_bytes: number }>
      if (assets.length > 100_000) throw new WorkspaceBackupError('旧库素材超过单次预检上限')
      const linkedSettings = Number(sourceDb.prepare(`SELECT count(*) FROM app_settings WHERE key IN ('textgen','backends','imagegen.llm','imagegen.comfyui','channel.wechat','channel.wechat.accounts','redfox.config','comic.storydiffusion','diehao.mcpKey','gzh.browser.readonly.auth')`).pluck().get())
      return { schema, records, assets, linkedSettings }
    })()
    let missing = 0, external = 0, changed = 0, minimumBytes = source.size + (wal?.size ?? 0)
    for (const asset of snapshot.assets) {
      signal?.throwIfAborted()
      const parts = typeof asset.relative_path === 'string' ? asset.relative_path.split(/[\\/]/) : []
      if (parts.length < 2 || !['media', 'articles', 'exports'].includes(parts[0]) || parts.some((part) => !part || /[\x00-\x1f:*?"<>|]/.test(part) || /[. ]$/.test(part))) {
        external++
        continue
      }
      const file = await managedFile(root, parts)
      if (!file) missing++
      else { minimumBytes += file.size; if (file.size !== asset.size_bytes) changed++ }
    }
    const space = await statfs(destination)
    if (!wal && !shm) {
      const after = await info(path)
      if (!after || after.mtimeMs !== source.mtimeMs || after.size !== source.size || await info(`${path}-wal`) || await info(`${path}-shm`) || await info(`${path}-journal`)) {
        throw new WorkspaceBackupError('预检时旧库发生变化，请先正常退出旧版再重试')
      }
    }
    return { schema: snapshot.schema, records: snapshot.records, assets: snapshot.assets.length, linkedSettings: snapshot.linkedSettings,
      missing, changed, external, minimumBytes, enoughSpaceForMinimum: space.bavail * space.bsize + (scratch ? source.size : 0) >= minimumBytes }
  } finally {
    close?.()
    if (scratch) {
      const actual = await realpath(scratch)
      if (dirname(actual) === destination && actual === scratch) await rm(scratch, { recursive: true, force: true })
    }
  }
}
