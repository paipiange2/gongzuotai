import { mkdtemp, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { PaipiangeDatabase } from '../src/host/storage/database'
import { storagePathsAt } from '../src/host/storage/paths'
import { exportWorkspace, stageRestore, switchWorkspace } from './workspaceBackup'

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'paipiange-backup-test-'))
  const profile = join(root, 'profile')
  const destination = join(root, '备份测试')
  const paths = storagePathsAt(join(profile, 'workspace'))
  await mkdir(destination)
  const storage = await PaipiangeDatabase.open({ paths, seedBuiltin: false })
  const media = 'media/uploads/示例.txt'
  const secret = 'synthetic-backup-secret-1234567890'
  await writeFile(join(paths.root, media), 'sample data')
  storage.db.prepare(`INSERT INTO assets(id,kind,name,mime_type,relative_path,size_bytes,created_at)
    VALUES('example', 'file', 'sample', 'text/plain', ?, 11, datetime('now'))`).run(media)
  storage.db.prepare(`INSERT INTO creations(id,type,title,params_json,created_at,updated_at)
    VALUES('creation-example','article','虚构作品',?,datetime('now'),datetime('now'))`)
    .run(JSON.stringify({ prompt: '保留内容', apiKey: secret }))
  storage.db.prepare("INSERT INTO tasks(id,kind,status,input_json,result_json,created_at) VALUES('example','text','queued',?,?,datetime('now'))")
    .run(JSON.stringify({ prompt: '保留任务输入', endpoint: `https://user:${secret}@example.invalid/v1` }), JSON.stringify({ secret }))
  storage.db.prepare("INSERT INTO tasks(id,kind,status,input_json,error_message,created_at) VALUES('failed','text','failed',?,?,datetime('now'))")
    .run(JSON.stringify({ prompt: '保留失败任务', token: secret }), `上游请求失败: Bearer ${secret}`)
  storage.db.prepare(`INSERT INTO publish_items(id,creation_id,platform,status,last_error,created_at,updated_at)
    VALUES('publish-example','creation-example','wechat','failed',?,datetime('now'),datetime('now'))`)
    .run(`https://user:${secret}@example.invalid/publish?api_key=${secret}`)
  storage.db.prepare("INSERT INTO app_settings(key,value_json,updated_at) VALUES('backend-secret-example',?,datetime('now'))").run(JSON.stringify('synthetic-do-not-export'))
  storage.db.prepare("INSERT INTO app_settings(key,value_json,updated_at) VALUES('textgen',?,datetime('now'))").run(JSON.stringify({ provider: 'synthetic', model: 'fixture', apiKey: secret }))
  storage.db.prepare("INSERT INTO app_settings(key,value_json,updated_at) VALUES('comic.prefs',?,datetime('now'))").run(JSON.stringify({ style: 'ink', token: secret }))
  await writeFile(join(paths.root, 'local-credential-blob'), 'synthetic-do-not-export')
  return { profile, destination, paths, storage, media, secret }
}

const realTest = { timeout: 45_000 }
describe('desktop workspace backup', () => {
  it('exports a streamed copy, removes settings and restores data with queued work paused', realTest, async () => {
    const { profile, destination, paths, storage, media, secret } = await fixture()
    try {
      await writeFile(join(paths.exports, 'large.bin'), Buffer.alloc(65 * 1024 * 1024, 42))
      const part = await exportWorkspace(storage, destination, profile)
      const bundle = join(destination, part.name)
      expect(part.files).toBe(3)
      expect((await stat(join(bundle, 'exports/large.bin'))).size).toBe(65 * 1024 * 1024)
      const exportedDb = await readFile(join(bundle, 'paipiange.sqlite'))
      expect(exportedDb.includes('synthetic-do-not-export')).toBe(false)
      expect(exportedDb.includes(secret)).toBe(false)
      expect(exportedDb.includes('保留任务输入')).toBe(true)
      await expect(stat(join(bundle, 'local-credential-blob'))).rejects.toMatchObject({ code: 'ENOENT' })
      await stageRestore(bundle, profile)
      await expect(stageRestore(bundle, profile)).rejects.toThrow(/已有/)
      storage.db.prepare("UPDATE tasks SET status='succeeded' WHERE id='example'").run()
      await writeFile(join(paths.root, media), 'old live data')
      storage.close()
      const transition = await switchWorkspace(paths.root)
      const restored = await PaipiangeDatabase.open({ paths, seedBuiltin: false })
      try {
        expect(restored.db.prepare("SELECT status FROM tasks WHERE id='example'").get()).toEqual({ status: 'paused' })
        const queued = restored.db.prepare("SELECT input_json, result_json FROM tasks WHERE id='example'").get() as { input_json: string; result_json: string }
        expect(JSON.parse(queued.input_json)).toEqual({ prompt: '保留任务输入', endpoint: 'https://[凭据已移除]@example.invalid/v1' })
        expect(queued.result_json).not.toContain(secret)
        const failed = restored.db.prepare("SELECT input_json, error_message FROM tasks WHERE id='failed'").get() as { input_json: string; error_message: string }
        expect(JSON.parse(failed.input_json)).toEqual({ prompt: '保留失败任务', token: '[凭据已移除]' })
        expect(failed.error_message).not.toContain(secret)
        const creation = restored.db.prepare("SELECT params_json FROM creations WHERE id='creation-example'").pluck().get() as string
        expect(JSON.parse(creation)).toEqual({ prompt: '保留内容', apiKey: '[凭据已移除]' })
        const publishError = restored.db.prepare("SELECT last_error FROM publish_items WHERE id='publish-example'").pluck().get() as string
        expect(publishError).not.toContain(secret)
        expect(JSON.parse(restored.db.prepare("SELECT value_json FROM app_settings WHERE key='textgen'").pluck().get() as string)).toEqual({ provider: 'synthetic', model: 'fixture' })
        expect(JSON.parse(restored.db.prepare("SELECT value_json FROM app_settings WHERE key='comic.prefs'").pluck().get() as string)).toEqual({ style: 'ink' })
        expect((await readFile(paths.database)).includes(secret)).toBe(false)
        expect(await readFile(join(paths.root, media), 'utf8')).toBe('sample data')
        await transition!.complete()
        expect(await switchWorkspace(paths.root)).toBeUndefined()
      } finally { restored.close() }
    } finally { storage.close() }
  })

  it('does not activate a damaged export and rolls back after a simulated interrupted switch', realTest, async () => {
    const { profile, destination, paths, storage, media } = await fixture()
    try {
      const bundle = join(destination, (await exportWorkspace(storage, destination, profile)).name)
      await writeFile(join(bundle, media), 'sample xxxx')
      await expect(stageRestore(bundle, profile)).rejects.toThrow(/校验失败/)
      expect(await switchWorkspace(paths.root)).toBeUndefined()
      const manifestPath = join(bundle, 'paipiange-backup.json')
      const saved = await readFile(manifestPath, 'utf8')
      const manifest = JSON.parse(saved)
      manifest.files[1].name = 'media/../outside'
      await writeFile(manifestPath, JSON.stringify(manifest))
      await expect(stageRestore(bundle, profile)).rejects.toThrow(/清单无效/)
      await writeFile(manifestPath, saved)
      await writeFile(join(bundle, media), 'sample data')
      await stageRestore(bundle, profile)
      storage.close()
      await writeFile(join(paths.root, media), 'original data')
      const pending = join(profile, 'workspace-restore-pending')
      const id = await readFile(join(pending, 'workspace-before-restore.txt'), 'utf8')
      await rename(paths.root, join(profile, `workspace-before-restore-${id}`))
      const recovery = await switchWorkspace(paths.root)
      expect(await readFile(join(paths.root, media), 'utf8')).toBe('sample data')
      await recovery!.rollback()
      expect(await readFile(join(paths.root, media), 'utf8')).toBe('original data')
      expect(await switchWorkspace(paths.root)).toBeUndefined()
    } finally { storage.close() }
  })
})
