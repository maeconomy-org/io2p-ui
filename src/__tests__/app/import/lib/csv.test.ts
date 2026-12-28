import { describe, expect, it } from 'vitest'

import { toCsv } from '@/app/import/lib/csv'

describe('toCsv', () => {
  it('quotes every field, doubles inner quotes and joins rows with CRLF', () => {
    expect(
      toCsv([
        ['a', 'b,c'],
        ['say "hi"', ''],
      ])
    ).toBe('\uFEFF"a","b,c"\r\n"say ""hi""",""')
  })

  it.each([
    '=HYPERLINK("https://evil.example","Open")',
    '+1',
    '-1+cmd',
    '@SUM(A1)',
    '\t=1',
    '\r=1',
    '\n=1',
    '  =1',
    '\uFF1D1',
  ])('makes %j text, so a spreadsheet does not run it', (value) => {
    expect(toCsv([[value]])).toBe(`\uFEFF"'${value.replaceAll('"', '""')}"`)
  })

  it('does not change a value that only holds such a character later', () => {
    expect(toCsv([['a=b', '12', 'Blok A - 1']])).toBe(
      '\uFEFF"a=b","12","Blok A - 1"'
    )
  })
})
