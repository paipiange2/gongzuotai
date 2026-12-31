import type Database from 'better-sqlite3'

const secretKeys = new Set([
  'apikey', 'xapikey', 'token', 'accesstoken', 'refreshtoken', 'authtoken', 'bearer', 'secret',
  'clientsecret', 'appsecret', 'password', 'passwd', 'authorization', 'cookie', 'mcpkey',
  'regionkey', 'accesskey', 'secretkey', 'privatekey', 'sessionid', 'xauthtoken',
])

function isSecretKey(key: string): boolean {
  const normalized = key.replace(/[^a-z0-9]/gi, '').toLowerCase()
  return secretKeys.has(normalized) || /(?:secret|apikey|token|password|passwd|privatekey|cookie|credential)$/.test(normalized)
}

const credentialPatterns: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[凭据已移除]'],
  [/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1[凭据已移除]@'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [凭据已移除]'],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[凭据已移除]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[凭据已移除]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[凭据已移除]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[凭据已移除]'],
  [/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[凭据已移除]'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[凭据已移除]'],
  [/([?&])(api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|app[-_]?secret|appsecret|password|passwd|mcp[-_]?key)=([^&#\s]*)/gi, '$1$2=[凭据已移除]'],
]

export function scrubText(text: string): string {
  let next = text
  for (const [pattern, replacement] of credentialPatterns) next = next.replace(pattern, replacement)
  return next
}

export function scrub<T>(value: T): T {
  if (typeof value === 'string') return scrubText(value) as unknown as T
  if (Array.isArray(value)) return value.map((item) => scrub(item)) as unknown as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSecretKey(key) ? '[凭据已移除]' : scrub(item)
    }
    return out as T
  }
  return value
}

/** Apply the portable-settings field whitelist before scrubbing a value. */
export function sanitizePortableSetting(key: string, value: unknown): unknown {
  if (key === 'textgen') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
    const record = value as Record<string, unknown>
    return {
      ...(typeof record.provider === 'string' ? { provider: record.provider.slice(0, 100) } : {}),
      ...(typeof record.model === 'string' ? { model: record.model.slice(0, 200) } : {}),
    }
  }
  if (key === 'comic.prefs' && value && typeof value === 'object' && !Array.isArray(value)) {
    const record = { ...(value as Record<string, unknown>) }
    delete record.apiKey
    delete record.token
    return scrub(record)
  }
  return scrub(value)
}

export function scrubJsonText(text: string): string {
  try {
    const parsed = JSON.parse(text)
    const next = scrub(parsed)
    const serialized = JSON.stringify(next)
    return serialized === JSON.stringify(parsed) ? text : serialized
  } catch {
    return scrubText(text)
  }
}

const sensitiveTextColumn = /(?:^|_)(?:error|error_message|last_error|last_error_message|message|detail|details|diagnostic|diagnostics|log|logs|log_text|note|url|external_url|source_url|cover_url)$/i

/**
 * Remove secret-shaped values and URL credentials from persisted text/JSON
 * columns. app_settings is handled separately because each caller applies its
 * own portable settings whitelist.
 */
export function scrubDatabaseContent(db: Database.Database, options?: { skipTables?: string[] }): number {
  db.pragma('trusted_schema = OFF')
  const skip = new Set(['app_settings', ...(options?.skipTables ?? [])])
  const tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>)
    .map((row) => row.name)
    .filter((name) => !skip.has(name))
  let changedCells = 0
  for (const table of tables) {
    const columns = (db.pragma(`table_info("${table.replace(/"/g, '""')}")`) as Array<{ name: string; type: string }>)
      .filter((column) => /_json$/i.test(column.name) || /json/i.test(column.type) || sensitiveTextColumn.test(column.name))
    if (!columns.length) continue
    const names = columns.map((column) => column.name)
    const jsonFlags = columns.map((column) => /_json$/i.test(column.name) || /json/i.test(column.type))
    const quoted = names.map((name) => `"${name.replace(/"/g, '""')}"`)
    const rows = db.prepare(`SELECT rowid AS __rowid, ${quoted.join(', ')} FROM "${table.replace(/"/g, '""')}"`).iterate() as Iterable<Record<string, unknown>>
    const updates: Array<{ rowid: unknown; values: unknown[] }> = []
    for (const row of rows) {
      let changedRow = false
      const values = names.map((name, index) => {
        const value = row[name]
        if (typeof value !== 'string') return value
        const cleaned = jsonFlags[index] ? scrubJsonText(value) : scrubText(value)
        if (cleaned !== value) {
          changedRow = true
          changedCells += 1
        }
        return cleaned
      })
      if (changedRow) updates.push({ rowid: row.__rowid, values })
    }
    if (updates.length) {
      const statement = db.prepare(`UPDATE "${table.replace(/"/g, '""')}" SET ${quoted.map((name) => `${name} = ?`).join(', ')} WHERE rowid = ?`)
      for (const update of updates) statement.run(...update.values, update.rowid)
    }
  }
  return changedCells
}
