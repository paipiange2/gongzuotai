import { describe, expect, it } from 'vitest'

;(globalThis as unknown as { __APP_VERSION__: string }).__APP_VERSION__ = '0.5.5'
const { compareVersions } = await import('./UpdateCheck')

describe('update version comparison', () => {
  it('compares semantic versions and ignores v prefix and prerelease suffixes', () => {
    expect(compareVersions('0.5.5', '0.5.5')).toBe(0)
    expect(compareVersions('v0.5.5', '0.5.5')).toBe(0)
    expect(compareVersions('0.5.5-beta.1', '0.5.5')).toBe(0)
    expect(compareVersions('0.5.4', '0.5.5')).toBe(-1)
    expect(compareVersions('0.6.0', '0.5.5')).toBe(1)
    expect(compareVersions('1.0', '0.9.9')).toBe(1)
  })

  it('falls back to string ordering for non-numeric versions', () => {
    expect(compareVersions('dev', 'dev')).toBe(0)
    expect(compareVersions('alpha', 'beta')).toBe(-1)
    expect(compareVersions('beta', 'alpha')).toBe(1)
  })
})
