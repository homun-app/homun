// G7 (fase guida): tema e accessibilità della guida — chiaro e scuro coi
// token esistenti. I testi (anche le righe grigie piccole) devono avere
// contrasto ≥ 4,5:1, e nel tema SCURO le schede si staccano dal fondo unico
// ANCHE per luminosità. La riga verde della guida usa un token DEDICATO
// (--guide-good): il chart-2 del tema chiaro è troppo chiaro per un testo.
// Bersagli dei clic ≥ 44 px, e mai informazione affidata solo al colore
// (aria-pressed sugli stati scelti). Stessa matematica WCAG di user-bubble.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CSS = fileURLToPath(new URL('../styles.css', import.meta.url))
const GUIDE = fileURLToPath(new URL('../components/GuideView.tsx', import.meta.url))
const MODEL = fileURLToPath(new URL('../components/GuideModelStep.tsx', import.meta.url))
const css = readFileSync(CSS, 'utf8')
const guideSrc = readFileSync(GUIDE, 'utf8')
const modelSrc = readFileSync(MODEL, 'utf8')
  // C0 (fase linguaggio): la tendina dei modelli sta in un file loro
  + readFileSync(fileURLToPath(new URL('../components/guide-model-select.tsx', import.meta.url)), 'utf8')

function cssBlock(selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`blocco ${selector} non trovato`)
  return css.slice(start, css.indexOf('\n}', start))
}

function tokenOf(block: string, name: string): string {
  const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(block)
  if (!m) throw new Error(`--${name} non trovato`)
  return m[1]!.trim()
}

function oklchToLinearRgb(value: string): [number, number, number] {
  const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/.exec(value)
  if (!m) throw new Error(`non è un oklch numerico: ${value}`)
  const [L, C, H] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const rad = (H * Math.PI) / 180
  const a = C * Math.cos(rad)
  const b = C * Math.sin(rad)
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b
  const l = l_ ** 3
  const mm = m_ ** 3
  const s = s_ ** 3
  return [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.7076147010 * s
  ]
}

const lum = (v: string): number => {
  const [r, g, b] = oklchToLinearRgb(v)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(fg: string, bg: string): number {
  const [y1, y2] = [lum(fg), lum(bg)].sort((x, w) => w - x)
  return (y1 + 0.05) / (y2 + 0.05)
}

const root = cssBlock(':root')
const dark = cssBlock('.dark')

describe('G7: i testi della guida hanno contrasto ≥ 4,5:1 in chiaro e in scuro', () => {
  it('muted-foreground (le righe grigie piccole) su background e su card', () => {
    for (const [name, block] of [['chiaro', root], ['scuro', dark]] as const) {
      const bg = tokenOf(block, 'background')
      const card = tokenOf(block, 'card')
      const mute = tokenOf(block, 'muted-foreground')
      expect(contrastRatio(mute, bg), `${name}: muted-foreground su background`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(mute, card), `${name}: muted-foreground su card`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('foreground su background e su card', () => {
    for (const [name, block] of [['chiaro', root], ['scuro', dark]] as const) {
      const bg = tokenOf(block, 'background')
      const card = tokenOf(block, 'card')
      const fg = tokenOf(block, 'foreground')
      expect(contrastRatio(fg, bg), `${name}: foreground su background`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(fg, card), `${name}: foreground su card`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('la riga verde della guida (--guide-good) ha il suo contrasto, anche nel chiaro', () => {
    // il token dedicato ESISTE nei due temi
    const goodLight = tokenOf(root, 'guide-good')
    const goodDark = tokenOf(dark, 'guide-good')
    expect(contrastRatio(goodLight, tokenOf(root, 'card'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(goodDark, tokenOf(dark, 'card'))).toBeGreaterThanOrEqual(4.5)
    // è lo stesso verde delle parole di esito nel resto dell'app
    expect(tokenOf(root, 'chart-2')).toBe(goodLight)
    expect(tokenOf(dark, 'chart-2')).toBe(goodDark)
  })

  it('destructive (la riga dell\'errore) su card nei due temi', () => {
    expect(contrastRatio(tokenOf(root, 'destructive'), tokenOf(root, 'card'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(tokenOf(dark, 'destructive'), tokenOf(dark, 'card'))).toBeGreaterThanOrEqual(4.5)
  })

  it('le schede stanno sul fondo della pagina e si staccano col bordo; menu e finestre, nello scuro, sono più chiari', () => {
    const L = (v: string) => Number(/oklch\(([\d.]+)/.exec(v)![1])
    for (const tema of [root, dark]) {
      expect(tokenOf(tema, 'card')).toBe(tokenOf(tema, 'background'))
      expect(Math.abs(L(tokenOf(tema, 'input')) - L(tokenOf(tema, 'background')))).toBeGreaterThanOrEqual(0.1)
    }
    expect(L(tokenOf(dark, 'popover')) - L(tokenOf(dark, 'background'))).toBeGreaterThanOrEqual(0.03)
  })
})

describe('G7: bersagli comodi e mai informazione solo dal colore', () => {
  it('le misure dei mockup approvati, mai sotto i 24 px di WCAG 2.2 (2.5.8)', () => {
    // i tondi dei colori: 34 px, a 8 di distanza; le facce 88 x 92
    expect(guideSrc).toMatch(/guide-color-[\s\S]{0,400}size-8\.5/)
    expect(guideSrc).toMatch(/guide-family-[\s\S]{0,400}h-23 w-22/)
    // lingua, servizi, chiave e modello sono i pezzi del catalogo (32, 38 e la riga intera)
    expect(guideSrc).toMatch(/<Select[^>]{0,300}data-testid="guide-language-select"/)
    expect(modelSrc).toMatch(/<ListRow[\s\S]{0,500}onClick=\{onPick\}/)
    expect(modelSrc).toMatch(/<Select[^>]{0,200}data-testid="guide-model-list"/)
    expect(guideSrc + modelSrc).not.toMatch(/<(input|select)\b/)
  })

  it('gli stati scelti si vedono anche senza colore: aria-pressed su facce, colori e permessi; i modelli in una tendina', () => {
    expect((guideSrc.match(/aria-pressed=/g) ?? []).length).toBeGreaterThanOrEqual(3)
    expect((modelSrc.match(/<Select\b/g) ?? []).length).toBeGreaterThanOrEqual(2)
  })

  it('il movimento ridotto spegne anche la scena della guida (segno che gira compreso)', () => {
    expect(css).toMatch(/prefers-reduced-motion[\s\S]{0,400}\.guide-stepin, \.guide-bubble-pop, \.guide-spin \{ animation: none \}/)
  })
})

describe('GC4: le sbavature viste nelle catture', () => {
  const BOT = fileURLToPath(new URL('../bot/Bot.tsx', import.meta.url))
  const botSrc = readFileSync(BOT, 'utf8')

  it('A3 thinking animates the high-contrast eyes inside the silhouette', () => {
    expect(botSrc).toContain('className="bot-eyes"')
    expect(css).toMatch(/bot--thinking[^{}]+\.bot-eyes\s*\{ animation: bot-look/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.bot \*[^}]+animation: none !important/)
    expect(css).toContain('.bots-paused .bot * { animation-play-state: paused !important; }')
    expect(botSrc).not.toContain('<animate')
  })
})
