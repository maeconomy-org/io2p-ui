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
    '-1+cmd',
    '+31 6 12345678',
    '-',
    '@SUM(A1)',
    '  =1',
    '\uFF1D1',
  ])('makes %j text, so a spreadsheet does not run it', (value) => {
    expect(toCsv([[value]])).toBe(`\uFEFF"'${value.replaceAll('"', '""')}"`)
  })

  it.each([
    ['a;=1+1', "a;'=1+1"],
    ['a; @SUM(A1);b', "a;' @SUM(A1);b"],
    ['a\t=1', "a\t'=1"],
    ['a\n+cmd', "a\n'+cmd"],
    ['a\r\n-cmd', "a\r\n'-cmd"],
    ['a;\n =1', "a;\n' =1"],
    ['\t=1', "\t'=1"],
    ['=1;=2', "'=1;'=2"],
    // Read with `;`, the quotes of this field do not hold: `""` is an empty text before `=1`.
    ['a;"=1"', `a;'""=1""`],
  ])('makes a later cell start in %j text', (value, expected) => {
    expect(toCsv([[value]])).toBe(`\uFEFF"${expected}"`)
  })

  it.each(['-5', '+3,5', '+1', '-1.234,56', 'a;-5', '-5;+3,5', 'a\n-2\nb'])(
    'keeps the plain number in %j',
    (value) => {
      expect(toCsv([[value]])).toBe(`\uFEFF"${value}"`)
    }
  )

  it('marks the formula beside a plain number only', () => {
    expect(toCsv([['-5;-5+cmd']])).toBe(`\uFEFF"-5;'-5+cmd"`)
  })

  it('does not change a value that only holds such a character later', () => {
    expect(toCsv([['a=b', '12', 'Blok A - 1', 'a; b']])).toBe(
      '\uFEFF"a=b","12","Blok A - 1","a; b"'
    )
  })
})
