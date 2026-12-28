import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      return entry === '__tests__' ? [] : walk(full)
    }
    return /\.tsx?$/.test(entry) ? [full] : []
  })

// A solid destructive background has to carry its own label token. In the dark theme the red is
// light, so a fixed white label on it reads at about 2.7:1.
const SOLID = /(?<![\w/-])(?:[a-z-]+:)*bg-destructive(?![\w/-])/
const WHITE = /(?<![\w/-])(?:[a-z-]+:)*text-white(?![\w-])/

// `text-destructive/80` on the 10% tint reads at about 4.0:1, under the 4.5:1 minimum for small text.
const FADED_TEXT = /(?<![\w/-])(?:[a-z-]+:)*text-destructive\/\d+/

describe('destructive text', () => {
  it('is never faded with an opacity', () => {
    const offenders = walk(join(process.cwd(), 'src')).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ file, line, number: index + 1 }))
        .filter(({ line }) => FADED_TEXT.test(line))
        .map(({ file, number }) => `${file}:${number}`)
    )

    expect(offenders).toEqual([])
  })
})

describe('a solid destructive background', () => {
  it('never carries a fixed white label', () => {
    const offenders = walk(join(process.cwd(), 'src')).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ file, line, number: index + 1 }))
        .filter(({ line }) => SOLID.test(line) && WHITE.test(line))
        .map(({ file, number }) => `${file}:${number}`)
    )

    expect(offenders).toEqual([])
  })
})
