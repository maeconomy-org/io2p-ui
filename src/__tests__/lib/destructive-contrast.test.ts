import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

type Rgb = [number, number, number]

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')

/** The `--name: H S% L%;` declarations of one theme block, as raw triples. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  const end = css.indexOf('\n  }', start)
  const block = css.slice(start, end)
  return Object.fromEntries(
    [
      ...block.matchAll(/--([a-z-]+):\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%;/g),
    ].map((m) => [m[1], `${m[2]} ${m[3]} ${m[4]}`])
  )
}

function hslToRgb(triple: string): Rgb {
  const [h, s, l] = triple.split(' ').map(Number)
  const sat = s / 100
  const light = l / 100
  const a = sat * Math.min(light, 1 - light)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

function over(top: Rgb, alpha: number, bottom: Rgb): Rgb {
  return top.map((c, i) => c * alpha + bottom[i] * (1 - alpha)) as Rgb
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const AA = 4.5

describe.each([
  ['light', ':root'],
  ['dark', '.dark'],
])('--destructive in the %s theme', (_name, selector) => {
  const t = tokens(selector)
  const red = hslToRgb(t.destructive)
  const background = hslToRgb(t.background)
  const card = hslToRgb(t.card)
  const label = hslToRgb(t['destructive-foreground'])

  it('reads as text on the page background', () => {
    expect(contrast(red, background)).toBeGreaterThanOrEqual(AA)
  })

  it('reads as text on a card', () => {
    expect(contrast(red, card)).toBeGreaterThanOrEqual(AA)
  })

  it('reads as text on its own 10% tint, on the background and on a card', () => {
    for (const base of [background, card]) {
      expect(contrast(red, over(red, 0.1, base))).toBeGreaterThanOrEqual(AA)
    }
  })

  it('carries the label of a destructive button, also on hover', () => {
    expect(contrast(label, red)).toBeGreaterThanOrEqual(AA)
    expect(contrast(label, over(red, 0.9, background))).toBeGreaterThanOrEqual(
      AA
    )
  })
})
