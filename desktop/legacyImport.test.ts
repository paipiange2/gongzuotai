import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { PaipiangeDatabase } from '../src/host/storage/database'
import { storagePathsAt } from '../src/host/storage/paths'
import { stageLegacyImport } from './legacyImport'
import { switchWorkspace } from './workspaceBackup'

const timeout = { timeout: 45_000 }

it('imports a legacy snapshot into an empty target, scrubs credentials, and leaves the source untouched', timeout, async () => {
  const parent = tmpdir()
  const root = await mkdtemp(join(parent, 'paipiange-legacy-import-'))
  const legacyPaths = storagePathsAt(join(root, '旧版'))
  const profile = join(root, '独立版')
  const targetPaths = storagePathsAt(join(profile, 'workspace'))
  await mkdir(profile)
  const legacy = await PaipiangeDatabase.open({ paths: legacyPaths, seedBuiltin: false })
  const target = await PaipiangeDatabase.open({ paths: targetPaths, seedBuiltin: true })
  const secret = 'synthetic-legacy-secret-do-not-copy'
  try {
    await writeFile(join(legacyPaths.uploads, '旧素材.txt'), 'legacy bytes')
    legacy.db.prepare(`INSERT INTO assets(id,kind,name,mime_type,relative_path,size_bytes,created_at)
      VALUES('legacy-asset','file','旧素材','text/plain','media/uploads/旧素材.txt',12,datetime('now'))`).run()
    legacy.db.prepare(`INSERT INTO assets(id,kind,name,mime_type,relative_path,size_bytes,created_at)
      VALUES('external-asset','file','外部素材','text/plain','media/../outside.txt',3,datetime('now'))`).run()
    legacy.db.prepare("INSERT INTO creations(id,type,title,created_at,updated_at) VALUES('c1','article','旧版作品',datetime('now'),datetime('now'))").run()
    legacy.db.prepare("INSERT INTO tasks(id,kind,status,input_json,queue_payload_json,created_at) VALUES('t1','textgen','running',?,?,datetime('now'))")
      .run(JSON.stringify({ prompt: '保留内容', apiKey: secret, endpoint: `https://user:${secret}@example.invalid/v1` }), JSON.stringify({ secret }))
    legacy.db.prepare("INSERT INTO app_settings(key,value_json,updated_at) VALUES('backends',?,datetime('now'))").run(JSON.stringify([{ apiKey: secret }]))
    legacy.db.prepare("INSERT INTO app_settings(key,value_json,updated_at) VALUES('textgen',?,datetime('now'))").run(JSON.stringify({ provider: 'synthetic', model: 'fixture', apiKey: secret }))
    legacy.db.prepare("INSERT INTO app_settings(key,value_json,updated_at) VALUES('comic.prefs',?,datetime('now'))").run(JSON.stringify({ style: 'ink', token: secret }))
    const sourceBefore = await readFile(legacyPaths.database)
    const result = await stageLegacyImport(legacyPaths.root, profile, target)
    expect(result).toMatchObject({ files: 1, externalAssets: 1, settingsMigrated: 3, protectedSettingsExcluded: 1, records: { creations: 1, tasks: 1 } })
    expect(JSON.stringify(result)).not.toContain(secret)
    expect(await readFile(legacyPaths.database)).toEqual(sourceBefore)
    expect(await readFile(join(legacyPaths.uploads, '旧素材.txt'), 'utf8')).toBe('legacy bytes')
    expect(await readdir(targetPaths.uploads)).not.toContain('旧素材.txt')
    // A second import is rejected until the pending switch completes.
    await expect(stageLegacyImport(legacyPaths.root, profile, target)).rejects.toThrow(/待恢复|待导入|已有/)
    await target.db.prepare("INSERT INTO creations(id,type,title,created_at,updated_at) VALUES('x','article','已有',datetime('now'),datetime('now'))").run()
    target.close()
    legacy.close()
    const transition = await switchWorkspace(targetPaths.root)
    const imported = await PaipiangeDatabase.open({ paths: targetPaths, seedBuiltin: false })
    try {
      expect(imported.db.prepare("SELECT title FROM creations WHERE id='c1'").get()).toEqual({ title: '旧版作品' })
      expect(imported.db.prepare("SELECT status,error_code,queue_payload_json FROM tasks WHERE id='t1'").get()).toEqual({ status: 'paused', error_code: 'legacy_import', queue_payload_json: null })
      const input = imported.db.prepare("SELECT input_json FROM tasks WHERE id='t1'").pluck().get() as string
      expect(input).toContain('保留内容')
      expect(input).not.toContain(secret)
      expect(input).not.toContain('user:')
      expect(imported.db.prepare("SELECT count(*) FROM app_settings WHERE key='backends'").pluck().get()).toBe(0)
      expect(JSON.parse(imported.db.prepare("SELECT value_json FROM app_settings WHERE key='textgen'").pluck().get() as string)).toEqual({ provider: 'synthetic', model: 'fixture' })
      expect(JSON.parse(imported.db.prepare("SELECT value_json FROM app_settings WHERE key='comic.prefs'").pluck().get() as string)).toEqual({ style: 'ink' })
      expect(await readFile(join(targetPaths.root, 'media/uploads/旧素材.txt'), 'utf8')).toBe('legacy bytes')
      expect((await readFile(targetPaths.database)).includes(secret)).toBe(false)
      expect((await readdir(join(targetPaths.root, 'backups'))).filter((name) => name.endsWith('.sqlite'))).toEqual([])
      await transition!.complete()
    } finally { imported.close() }
  } finally {
    legacy.close()
    target.close()
    if (dirname(root) === parent) await rm(root, { recursive: true, force: true })
  }
})

it('refuses non-empty targets and missing managed assets without changing either workspace', timeout, async () => {
  const parent = tmpdir()
  const root = await mkdtemp(join(parent, 'paipiange-legacy-reject-'))
  const legacyPaths = storagePathsAt(join(root, '旧版'))
  const profile = join(root, '独立版')
  const targetPaths = storagePathsAt(join(profile, 'workspace'))
  await mkdir(profile)
  const legacy = await PaipiangeDatabase.open({ paths: legacyPaths, seedBuiltin: false })
  const target = await PaipiangeDatabase.open({ paths: targetPaths, seedBuiltin: true })
  try {
    legacy.db.prepare(`INSERT INTO assets(id,kind,name,mime_type,relative_path,size_bytes,created_at)
      VALUES('missing','file','缺失','text/plain','media/uploads/缺失.txt',3,datetime('now'))`).run()
    await expect(stageLegacyImport(legacyPaths.root, profile, target)).rejects.toThrow(/不完整/)
    expect(await readdir(profile)).not.toContain('workspace-restore-pending')
    await writeFile(join(legacyPaths.uploads, '缺失.txt'), 'abc')
    target.db.prepare("INSERT INTO creations(id,type,title,created_at,updated_at) VALUES('x','article','已有',datetime('now'),datetime('now'))").run()
    await expect(stageLegacyImport(legacyPaths.root, profile, target)).rejects.toThrow(/只允许导入空目标/)
    expect(await readdir(profile)).not.toContain('workspace-restore-pending')
    expect(await readdir(targetPaths.root)).toEqual(expect.arrayContaining(['paipiange.sqlite', 'media']))
  } finally {
    legacy.close()
    target.close()
    if (dirname(root) === parent) await rm(root, { recursive: true, force: true })
  }
})
