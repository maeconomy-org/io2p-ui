import { describe, it, expect } from 'vitest'

import { SECURITY_HEADERS } from '../../../security-headers.mjs'

const header = (key: string) =>
  SECURITY_HEADERS.find((h) => h.key === key)?.value

describe('security headers', () => {
  it('sends the Content-Security-Policy directives that need no nonce', () => {
    const csp = header('Content-Security-Policy')
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("base-uri 'self'")
    expect(csp).toContain("form-action 'self'")
  })

  it('sets no directive that can break a page', () => {
    const csp = header('Content-Security-Policy') ?? ''
    for (const name of [
      'script-src',
      'style-src',
      'default-src',
      'object-src',
      'connect-src',
      'img-src',
    ]) {
      expect(csp).not.toContain(name)
    }
  })

  it('serves them on every route through the Next config', async () => {
    const { default: config } = await import('../../../next.config.mjs')
    const rules = await config.headers!()
    const everywhere = rules.find((r) => r.source === '/(.*)')
    expect(everywhere?.headers).toEqual(SECURITY_HEADERS)
  })

  it('keeps the headers that were already set', () => {
    expect(header('X-Frame-Options')).toBe('DENY')
    expect(header('X-Content-Type-Options')).toBe('nosniff')
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
  })
})
