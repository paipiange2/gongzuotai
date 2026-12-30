import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { PaipiangeDatabase } from '../src/host/storage/database'
import { latestSchemaVersion } from '../src/host/storage/migrations'
import { storagePathsAt } from '../src/host/storage/paths'
import { inspectLegacyWorkspace } from './legacyPreflight'

it('reads committed WAL records, counts missing and external references, and leaves the source DB unchanged', { timeout: 30_000 }, async () => {
  const parent = tmpdir()
  const root = await mkdtemp(join(parent, 'paipiange-legacy-test-'))
  const paths = storagePathsAt(join(root, '旧版'))
  const profile = join(root, '独立版')
  const storage = await PaipiangeDatabase.open({ paths, seedBuiltin: false })
  try {
    await mkdir(profile)
    await writeFile(join(paths.uploads, '实际文件.txt'), 'abc')
    const insert = storage.db.prepare(`INSERT INTO assets(id,kind,name,mime_type,relative_path,size_bytes,created_at)
      VALUES (?, 'file', '示例', 'text/plain', ?, ?, datetime('now'))`)
    insert.run('present', 'media/uploads/实际文件.txt', 4)
    insert.run('missing', 'media/uploads/缺失.txt', 3)
    insert.run('external', 'media/../outside.txt', 3)
    storage.db.exec("INSERT INTO app_settings(key,value_json,updated_at) VALUES('backends','\"fixture-only\"',datetime('now'))")
    const before = await readFile(paths.database)
    const wal = await readFile(`${paths.database}-wal`)
    const summary = await inspectLegacyWorkspace(paths.root, profile)
    expect(summary).toMatchObject({ schema: latestSchemaVersion, assets: 3, missing: 1, changed: 1, external: 1, linkedSettings: 1 })
    expect(JSON.stringify(summary)).not.toMatch(/fixture-only|实际文件|outside/)
    expect(await readFile(paths.database)).toEqual(before)
    expect(await readFile(`${paths.database}-wal`)).toEqual(wal)
    storage.db.pragma(`user_version = ${latestSchemaVersion + 1}`)
    await expect(inspectLegacyWorkspace(paths.root, profile)).rejects.toThrow('版本不受支持')
    storage.db.pragma(`user_version = ${latestSchemaVersion}`)
    storage.close()
    const files = await readdir(paths.root)
    expect(files).not.toContain('paipiange.sqlite-shm')
    await expect(inspectLegacyWorkspace(paths.root, profile)).resolves.toMatchObject({ assets: 3 })
    expect(await readdir(paths.root)).toEqual(files)
  } finally {
    storage.close()
    if (dirname(root) === parent) await rm(root, { recursive: true, force: true })
  }
})
