import { describe, it, expect } from 'vitest'

import { scrubUrlText } from '@/lib/observability/redact'

describe('scrubUrlText', () => {
  it('drops the query string of a relative path', () => {
    expect(scrubUrlText('/reset-password?token=abc123')).toBe('/reset-password')
  })

  it('drops the query string and fragment of an absolute URL', () => {
    expect(scrubUrlText('https://app.test/a/b?x=1&y=2#top')).toBe(
      'https://app.test/a/b'
    )
  })

  it('drops the query string of a URL inside a sentence', () => {
    expect(
      scrubUrlText(
        'fetch GET https://autocomplete.search.hereapi.com/v1/autocomplete?q=ab&apiKey=SECRET ok'
      )
    ).toBe(
      'fetch GET https://autocomplete.search.hereapi.com/v1/autocomplete ok'
    )
  })

  it('replaces an e-mail address, also inside a path', () => {
    expect(scrubUrlText('/users/jan.de.vries@example.nl/profile')).toBe(
      '/users/[REDACTED_EMAIL]/profile'
    )
    expect(scrubUrlText('sent to a@b.example')).toBe('sent to [REDACTED_EMAIL]')
  })

  it('leaves text without a URL query or e-mail address alone', () => {
    expect(scrubUrlText('Why is the sky blue? Nobody knows')).toBe(
      'Why is the sky blue? Nobody knows'
    )
    expect(scrubUrlText('/objects/abc')).toBe('/objects/abc')
    expect(scrubUrlText('')).toBe('')
  })
})
