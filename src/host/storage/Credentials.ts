import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Only the backend opens records. The main process protects the random key with Windows safeStorage. */
export class Credentials {
  constructor(private readonly root: string, private readonly key?: Buffer) {}

  get(name: string): unknown {
    if (!this.key) return undefined
    try {
      const body = readFileSync(this.path(name))
      const decipher = createDecipheriv('aes-256-gcm', this.key, body.subarray(0, 12))
      decipher.setAAD(Buffer.from(name))
      decipher.setAuthTag(body.subarray(12, 28))
      return JSON.parse(Buffer.concat([decipher.update(body.subarray(28)), decipher.final()]).toString('utf8'))
    } catch { return undefined }
  }

  set(name: string, value: unknown): void {
    if (!this.key) throw new Error('Windows 凭据保护不可用，请检查系统后重新配置')
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce)
    cipher.setAAD(Buffer.from(name))
    const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
    mkdirSync(this.root, { recursive: true })
    const path = this.path(name)
    const temp = `${path}.${randomBytes(8).toString('hex')}.tmp`
    try {
      writeFileSync(temp, Buffer.concat([nonce, cipher.getAuthTag(), body]), { flag: 'wx', mode: 0o600 })
      renameSync(temp, path)
    } finally { rmSync(temp, { force: true }) }
  }

  delete(name: string): void { rmSync(this.path(name), { force: true }) }

  private path(name: string): string {
    if (!/^[\w.-]+$/.test(name) || name === '.' || name === '..') throw new Error('无效凭据名称')
    return join(this.root, `${name}.vault`)
  }
}
