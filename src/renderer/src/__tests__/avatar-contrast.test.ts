import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')

const HEX = /^#[0-9a-f]{6}$/i
const SWATCHES = ['--bot-soft-c1', '--bot-soft-c2', '--bot-soft-c3', '--bot-soft-c4', '--bot-soft-c5', '--bot-soft-c6', '--bot-soft-c7']

function variable(name: string): string {
  const [, value] = css.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`)) ?? []
  if (!value) throw new Error(`Missing ${name}`)
  return value.toLowerCase()
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [lr, lg, lb] = [r, g, b].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('bot palette', () => {
  it('defines seven distinct #rrggbb swatches', () => {
    const values = SWATCHES.map(variable)
    values.forEach((v) => expect(v).toMatch(HEX))
    expect(new Set(values).size).toBe(SWATCHES.length)
  })

  it('keeps all swatches >= 4.5:1 against --bot-ink', () => {
    const ink = variable('--bot-ink')
    SWATCHES.forEach((name) =>
      expect(contrast(variable(name), ink), name).toBeGreaterThanOrEqual(4.5),
    )
  })

  it('keeps --bot-main >= 4.5:1 against --bot-main-ink', () => {
    expect(contrast(variable('--bot-main'), variable('--bot-main-ink'))).toBeGreaterThanOrEqual(4.5)
  })
})
