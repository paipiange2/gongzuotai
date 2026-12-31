import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { PaipiangeDatabase } from './database'
import { storagePathsAt } from './paths'
import { PublishRepository } from './publishRepository'
import { TaskRepository } from './taskRepository'
import { scrub, scrubDatabaseContent, scrubJsonText, scrubText } from './secretScrub'

it('scrubs secret-shaped fields and credential strings while preserving normal content', () => {
  const secret = 'synthetic-fixture-secret-1234567890'
  const scrubbed = scrub({
    prompt: '保留内容',
    apiKey: secret,
    nested: {
      nestedSecret: secret,
      accessToken: secret,
      list: [`Bearer ${secret}`, `https://user:${secret}@example.invalid/v1`, 'sk-syntheticfixture1234567890', `https://example.invalid/?api_key=${secret}&topic=keep`],
      normal: '普通文本',
    },
  }) as Record<string, unknown>
  expect(scrubbed.prompt).toBe('保留内容')
  const text = JSON.stringify(scrubbed)
  expect(text).not.toContain(secret)
  expect(text).not.toContain('syntheticfixture1234567890')
  expect(text).toContain('topic=keep')
  expect(text).toContain('普通文本')
  expect(scrubText(`token=abc123 ${secret}`)).toContain('token=abc123')
  expect(scrubJsonText('not json but sk-syntheticfixture1234567890')).not.toContain('syntheticfixture1234567890')
  expect(scrubJsonText('{"keep":1,"token":"x"}')).toBe('{"keep":1,"token":"[凭据已移除]"}')
  expect(scrubJsonText('{"keep":1}')).toBe('{"keep":1}')
})

it('scrubs persisted JSON and error columns without touching app_settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'paipiange-scrub-test-'))
  const paths = storagePathsAt(join(root, 'workspace'))
  const storage = await PaipiangeDatabase.open({ paths, seedBuiltin: false })
  const secret = 'synthetic-db-secret-1234567890'
  try {
    storage.db.prepare("INSERT INTO tasks(id,kind,status,input_json,result_json,error_message,created_at) VALUES('t1','textgen','failed',?,?,?,datetime('now'))")
      .run(JSON.stringify({ prompt: '保留内容', token: secret }), JSON.stringify({ output: `Bearer ${secret}` }), `request failed: https://user:${secret}@example.invalid/v1`)
    storage.db.prepare("INSERT INTO app_settings(key,value_json,updated_at) VALUES('backends',?,datetime('now'))").run(JSON.stringify([{ apiKey: secret }]))
    const changed = scrubDatabaseContent(storage.db)
    expect(changed).toBe(3)
    const row = storage.db.prepare("SELECT input_json, result_json, error_message FROM tasks WHERE id='t1'").get() as Record<string, string>
    expect(row.input_json).toContain('保留内容')
    expect(JSON.stringify(row)).not.toContain(secret)
    expect(JSON.parse(row.input_json)).toEqual({ prompt: '保留内容', token: '[凭据已移除]' })
    expect(storage.db.prepare("SELECT value_json FROM app_settings WHERE key='backends'").pluck().get()).toContain(secret)
  } finally {
    storage.close()
    await rm(root, { recursive: true, force: true })
  }
})

it('scrubs task input, queue payload and error logs before persisting them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'paipiange-task-scrub-test-'))
  const paths = storagePathsAt(join(root, 'workspace'))
  const storage = await PaipiangeDatabase.open({ paths, seedBuiltin: false })
  const tasks = new TaskRepository(storage.db)
  const secret = 'synthetic-task-secret-1234567890'
  try {
    const queued = tasks.enqueue({
      kind: 'text',
      input: { prompt: '保留任务提示', token: secret },
      queuePayload: { request: { topic: `Bearer ${secret}` }, authorization: `Bearer ${secret}` },
    })
    expect(queued.input).toEqual({ prompt: '保留任务提示', token: '[凭据已移除]' })
    expect(JSON.stringify(queued.queuePayload)).not.toContain(secret)
    const stored = tasks.getById(queued.id)!
    expect(JSON.stringify(stored)).not.toContain(secret)
    expect(stored.queuePayload?.request).toEqual({ topic: 'Bearer [凭据已移除]' })
    tasks.claimNext(new Date(Date.now() + 1000))
    tasks.markFailed(queued.id, 'upstream', `request failed: https://user:${secret}@example.invalid/v1`, { detail: `sk-syntheticfixture1234567890` })
    const failed = tasks.getById(queued.id)!
    expect(failed.status).toBe('failed')
    expect(failed.errorMessage).not.toContain(secret)
    expect(JSON.stringify(failed.result)).not.toContain('syntheticfixture1234567890')
    const started = tasks.start({ kind: 'image', input: { prompt: '直接生成', apiKey: secret } })
    tasks.markFailed(started.id, 'imagegen', `upstream echoed Bearer ${secret}`, {})
    const direct = tasks.getById(started.id)!
    expect(JSON.stringify(direct)).not.toContain(secret)
    expect((await readFile(paths.database)).includes(secret)).toBe(false)
  } finally {
    storage.close()
    await rm(root, { recursive: true, force: true })
  }
})

it('scrubs publish attempt requests, results and masked errors before persisting', async () => {
  const root = await mkdtemp(join(tmpdir(), 'paipiange-publish-scrub-test-'))
  const paths = storagePathsAt(join(root, 'workspace'))
  const storage = await PaipiangeDatabase.open({ paths, seedBuiltin: false })
  const repo = new PublishRepository(storage.db)
  const secret = 'synthetic-publish-secret-1234567890'
  try {
    storage.db.prepare("INSERT INTO creations(id,type,title,params_json,created_at,updated_at) VALUES('creation-example','article','虚构作品','{}',datetime('now'),datetime('now'))").run()
    const item = repo.create({ creationId: 'creation-example', platform: 'wechat' })
    const attempt = repo.createAttempt({
      publishItemId: item.id,
      platform: 'wechat',
      action: 'wechat_draft',
      request: { appSecret: secret, title: '保留标题', endpoint: `https://user:${secret}@example.invalid/draft` },
    })
    expect(JSON.stringify(repo.getAttempt(attempt.id))).not.toContain(secret)
    expect(repo.getAttempt(attempt.id)?.request.title).toBe('保留标题')
    repo.finishAttempt(attempt.id, {
      status: 'failed',
      errorMessage: `上传失败：Bearer ${secret}`,
      result: { detail: `https://example.invalid/?access_token=${secret}` },
    })
    expect(JSON.stringify(repo.getAttempt(attempt.id))).not.toContain(secret)
    expect(repo.getById(item.id)?.lastError).not.toContain(secret)
    expect((await readFile(paths.database)).includes(secret)).toBe(false)
  } finally {
    storage.close()
    await rm(root, { recursive: true, force: true })
  }
})
