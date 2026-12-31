import { describe, expect, it } from 'vitest'
import { injectOfflineFonts } from './renderer'

describe('injectOfflineFonts', () => {
  it('inlines bundled OFL Chinese fonts without altering the original HTML', () => {
    const html = '<!doctype html><html><body><p>中文验收</p></body></html>'
    const out = injectOfflineFonts(html)
    expect(out.startsWith(html)).toBe(true)
    expect(out).toContain('@font-face')
    expect(out).toContain('PaipiangeSans')
    expect(out).toContain('PaipiangeSerif')
    expect(out).toContain('data:font/woff2;base64,')
    expect(out).toContain('font-family:"PaipiangeSans"')
  })
})
