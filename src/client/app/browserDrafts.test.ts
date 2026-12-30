import { expect, it } from 'vitest'
import { BROWSER_DRAFT_KEYS, collectBrowserDrafts, importBrowserDraftsFile, isDraftKey, restoreBrowserDrafts } from './browserDrafts'

class MemoryStorage implements Storage {
  private items = new Map<string, string>()
  get length() { return this.items.size }
  clear() { this.items.clear() }
  getItem(key: string) { return this.items.has(key) ? this.items.get(key)! : null }
  key(index: number) { return [...this.items.keys()][index] ?? null }
  removeItem(key: string) { this.items.delete(key) }
  setItem(key: string, value: string) { this.items.set(key, String(value)) }
}

it('exports only whitelisted browser draft keys and restores missing entries without overwriting existing ones', () => {
  const source = new MemoryStorage()
  const target = new MemoryStorage()
  source.setItem(BROWSER_DRAFT_KEYS[0], '{"active":"docs"}')
  source.setItem('paipiange.studio-draft.video-1', '{"prompt":"虚构"}')
  source.setItem('paipiange.theme', 'dark')
  source.setItem('unrelated.thirdParty', 'should-not-export')
  expect(isDraftKey('unrelated.thirdParty')).toBe(false)
  const bundle = collectBrowserDrafts(source)
  expect(Object.keys(bundle.entries).sort()).toEqual(['paipiange.studio-draft.video-1', 'paipiange.theme', 'paipiange.workspace.v1'])
  expect(JSON.stringify(bundle)).not.toContain('should-not-export')
  target.setItem('paipiange.theme', 'light')
  expect(restoreBrowserDrafts(JSON.parse(JSON.stringify(bundle)), target)).toEqual({ imported: 2, skipped: 1 })
  expect(target.getItem('paipiange.theme')).toBe('light')
  expect(target.getItem('paipiange.studio-draft.video-1')).toBe('{"prompt":"虚构"}')
})

it('rejects malformed or unexpected draft bundles', async () => {
  const storage = new MemoryStorage()
  expect(() => restoreBrowserDrafts({ format: 'other', version: 1, entries: {} }, storage)).toThrow(/不是有效/)
  expect(() => restoreBrowserDrafts({ format: 'paipiange-browser-drafts', version: 1, entries: { 'unrelated.thirdParty': 'x' } }, storage)).toThrow(/不受支持/)
  expect(() => restoreBrowserDrafts({ format: 'paipiange-browser-drafts', version: 1, entries: { 'paipiange.theme': 'x'.repeat(512 * 1024 + 1) } }, storage)).toThrow(/大小上限/)
  const file = new File(['not json'], 'drafts.json', { type: 'application/json' })
  await expect(importBrowserDraftsFile(file, storage)).rejects.toThrow(/JSON/)
  const valid = new File([JSON.stringify({ format: 'paipiange-browser-drafts', version: 1, entries: { 'paipiange.theme': 'sepia' } })], 'drafts.json')
  await expect(importBrowserDraftsFile(valid, storage)).resolves.toEqual({ imported: 1, skipped: 0 })
})
