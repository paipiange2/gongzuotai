import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Credentials } from './Credentials'
import { PaipiangeDatabase } from './database'
import { PROTECTED_SETTING_KEYS, SettingsRepository } from './SettingsRepository'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('sensitive settings boundary', () => {
  it('keeps every protected setting out of SQLite and stores vault records separately', async () => {
    const root = join(tmpdir(), `paipiange-sensitive-audit-${crypto.randomUUID()}`)
    roots.push(root)
    const storage = await PaipiangeDatabase.open({ dataRoot: root, seedBuiltin: false })
    try {
      const credentials = new Credentials(join(root, 'credentials'), randomBytes(32))
      const settings = new SettingsRepository(storage.db, credentials)
      settings.setLlmImageConfig({ baseUrl: 'https://example.invalid/v1', apiKey: 'fixture-image-key', model: 'image-model' })
      settings.setComfyUiConfig({ server: 'http://127.0.0.1:8188' })
      settings.setWechatChannelConfig({ appId: 'wx-fixture', appSecret: 'fixture-wechat-secret', defaultAuthor: '匿名作者' })
      settings.saveWechatAccount({ name: '示例账号', appId: 'wx-example', appSecret: 'fixture-account-secret' })
      settings.setStoryDiffusionConfig({ endpoint: 'http://127.0.0.1:9000', token: 'fixture-story-token' })
      settings.setGzhBrowserReadonlyAuthRaw({ cookie: 'fixture-cookie' })
      settings.setRedFoxConfig({ apiKey: 'fixture-redfox-key', enabled: true })
      settings.setDiehaoKey('fixture-mcp-key')
      settings.createBackend({ name: 'fixture', kind: 'llm-text', text: { baseUrl: 'https://example.invalid/v1', apiKey: 'fixture-backend-key', model: 'text-model' } })

      const rows = storage.db.prepare('SELECT key, value_json FROM app_settings').all() as Array<{ key: string; value_json: string }>
      expect(rows.filter((row) => PROTECTED_SETTING_KEYS.some((key) => row.key === key))).toEqual([])
      expect(JSON.stringify(rows)).not.toContain('fixture-')
      const vault = readdirSync(join(root, 'credentials')).filter((name) => name.endsWith('.vault'))
      expect(vault.sort()).toEqual(PROTECTED_SETTING_KEYS.map((key) => `${key}.vault`).sort())
      expect(vault.every((name) => existsSync(join(root, 'credentials', name)))).toBe(true)
    } finally {
      storage.close()
    }
  })

  it('redacts every client-facing summary and backend projection while host-only getters keep secrets', async () => {
    const root = join(tmpdir(), `paipiange-sensitive-summary-${crypto.randomUUID()}`)
    roots.push(root)
    const storage = await PaipiangeDatabase.open({ dataRoot: root, seedBuiltin: false })
    const secrets = [
      'fixture-image-key',
      'fixture-wechat-secret',
      'fixture-account-secret',
      'fixture-story-token',
      'fixture-cookie',
      'fixture-redfox-key',
      'fixture-backend-key',
      'fixture-tts-key',
      'fixture-mcp-key',
    ]
    try {
      const credentials = new Credentials(join(root, 'credentials'), randomBytes(32))
      const settings = new SettingsRepository(storage.db, credentials)
      settings.setLlmImageConfig({ baseUrl: 'https://example.invalid/v1', apiKey: 'fixture-image-key', model: 'image-model' })
      settings.setComfyUiConfig({ server: 'http://127.0.0.1:8188' })
      settings.setWechatChannelConfig({ appId: 'wx-fixture', appSecret: 'fixture-wechat-secret', defaultAuthor: '匿名作者' })
      const account = settings.saveWechatAccount({ name: '示例账号', appId: 'wx-example', appSecret: 'fixture-account-secret' })
      settings.setStoryDiffusionConfig({ endpoint: 'http://127.0.0.1:9000', token: 'fixture-story-token' })
      settings.setGzhBrowserReadonlyAuthRaw({ cookie: 'fixture-cookie' })
      settings.setRedFoxConfig({ apiKey: 'fixture-redfox-key', enabled: true })
      settings.setDiehaoKey('fixture-mcp-key')
      const text = settings.createBackend({ name: 'text', kind: 'llm-text', text: { baseUrl: 'https://example.invalid/v1', apiKey: 'fixture-backend-key', model: 'text-model' } })
      const image = settings.createBackend({ name: 'image', kind: 'llm-image', llm: { baseUrl: 'https://example.invalid/v1', apiKey: 'fixture-backend-key', model: 'image-model' } })
      const tts = settings.createBackend({ name: 'tts', kind: 'tts', tts: { protocol: 'openai', baseUrl: 'https://example.invalid/v1', apiKey: 'fixture-tts-key', model: 'tts-model' } })
      const updated = settings.updateBackend(text.id, { name: 'text-updated' })

      const clientFacing = [
        settings.listBackends(),
        settings.getBackend(image.id),
        settings.getBackend(tts.id),
        settings.listWechatAccounts(),
        settings.getWechatChannelSummary(),
        settings.getImageGenSummary(),
        settings.getStoryDiffusionSummary(),
        settings.getRedFoxSummary(),
        account,
        text,
        image,
        tts,
        updated,
      ]
      const serialized = JSON.stringify(clientFacing)
      for (const secret of secrets) expect(serialized).not.toContain(secret)
      expect(settings.listBackends().find((item) => item.id === text.id)).toMatchObject({ text: { apiKey: '', hasApiKey: true } })
      expect(settings.listBackends().find((item) => item.id === tts.id)).toMatchObject({ tts: { apiKey: '', hasApiKey: true } })
      expect(settings.getWechatChannelSummary().hasAppSecret).toBe(true)
      expect(settings.getStoryDiffusionSummary().hasToken).toBe(true)
      expect(settings.getRedFoxSummary().hasApiKey).toBe(true)

      expect(settings.listBackendsWithSecrets().find((item) => item.id === text.id)?.text?.apiKey).toBe('fixture-backend-key')
      expect(settings.getLlmImageConfig()?.apiKey).toBe('fixture-image-key')
      expect(settings.getWechatChannelConfig()?.appSecret).toBe('fixture-account-secret')
      expect(settings.getStoryDiffusionConfig().token).toBe('fixture-story-token')
      expect(settings.getRedFoxConfig().apiKey).toBe('fixture-redfox-key')
      expect(settings.getDiehaoKey()).toBe('fixture-mcp-key')
      expect(JSON.stringify(settings.getGzhBrowserReadonlyAuthRaw())).toContain('fixture-cookie')
    } finally {
      storage.close()
    }
  })
})
