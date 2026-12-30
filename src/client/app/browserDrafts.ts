export const BROWSER_DRAFT_KEYS = [
  'paipiange.workspace.v1',
  'paipiange.theme',
  'paipiange.characterRoles',
  'paipiange:comic:lastModels:v1',
  'paipiange.ecom.gallery.v1',
  'paipiange.ecom.scripts.v1',
  'paipiange.ecom.products.v1',
  'paipiange:gzh:last-experience-device',
  'paipiange.gzh.defaultAutoSyncWechatDraft',
  'paipiange.muse.backendId',
  'paipiange.muse.activeTaskId',
  'paipiange:storybook:lastModels:v2',
  'paipiange.template.imagePick',
] as const
const draftPrefix = 'paipiange.studio-draft.'
const format = 'paipiange-browser-drafts'
const maxEntries = 100
const maxItemBytes = 512 * 1024
const maxTotalBytes = 4 * 1024 * 1024

export type BrowserDraftBundle = {
  format: typeof format
  version: 1
  exportedAt: string
  entries: Record<string, string>
}

export function isDraftKey(key: string) {
  return (BROWSER_DRAFT_KEYS as readonly string[]).includes(key) || key.startsWith(draftPrefix)
}

export function collectBrowserDrafts(storage: Storage = window.localStorage): BrowserDraftBundle {
  const entries: Record<string, string> = {}
  let total = 0
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (!key || !isDraftKey(key)) continue
    const value = storage.getItem(key)
    if (typeof value !== 'string' || new TextEncoder().encode(value).byteLength > maxItemBytes) continue
    const bytes = new TextEncoder().encode(value).byteLength
    if (total + bytes > maxTotalBytes || Object.keys(entries).length >= maxEntries) break
    entries[key] = value
    total += bytes
  }
  return { format, version: 1, exportedAt: new Date().toISOString(), entries }
}

export function restoreBrowserDrafts(input: unknown, storage: Storage = window.localStorage) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('不是有效的浏览器草稿文件')
  const bundle = input as Partial<BrowserDraftBundle>
  if (bundle.format !== format || bundle.version !== 1 || !bundle.entries || typeof bundle.entries !== 'object' || Array.isArray(bundle.entries)) throw new Error('不是有效的浏览器草稿文件')
  const entries = Object.entries(bundle.entries)
  if (entries.length > maxEntries) throw new Error('草稿条目过多')
  let total = 0
  for (const [key, value] of entries) {
    if (!isDraftKey(key) || typeof value !== 'string') throw new Error('草稿文件包含不受支持的字段')
    total += new TextEncoder().encode(value).byteLength
    if (new TextEncoder().encode(value).byteLength > maxItemBytes || total > maxTotalBytes) throw new Error('草稿文件超过大小上限')
  }
  let imported = 0
  let skipped = 0
  for (const [key, value] of entries) {
    if (storage.getItem(key) !== null) { skipped++; continue }
    storage.setItem(key, value)
    imported++
  }
  return { imported, skipped }
}

export function downloadBrowserDrafts() {
  const bundle = collectBrowserDrafts()
  const count = Object.keys(bundle.entries).length
  if (!count) throw new Error('当前浏览器没有可导出的草稿或偏好')
  const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `paipiange-browser-drafts-${new Date().toISOString().slice(0, 10)}.json`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return { entries: count }
}

export async function importBrowserDraftsFile(file: File, storage: Storage = window.localStorage) {
  if (file.size > maxTotalBytes + 64 * 1024) throw new Error('草稿文件超过大小上限')
  const text = await file.text()
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { throw new Error('草稿文件不是有效的 JSON') }
  return restoreBrowserDrafts(parsed, storage)
}
