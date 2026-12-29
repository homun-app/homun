// Fase design (DS1): i TOKEN del sistema, in styles.css. «Un sistema di
// regole piccolo, scritto in un posto solo»: questo test guarda il POSTO
// (il blocco @theme) e, con il CSS compilato da Tailwind, che ogni token
// generi davvero la sua utility con il valore deciso. I valori sono quelli dei
// mockup approvati il 27 dicembre 2026: stanno nelle quattro tabelle qui sotto,
// e in nessun altro posto di questo file.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { compileRenderer, CSS_PATH, deadClasses } from '../../renderer/src/__tests__/tailwind-compile'

const CSS = readFileSync(CSS_PATH, 'utf8')

/** Le dieci dimensioni di testo: nome → [dimensione, interlinea]. `label` (14/20, peso 400) è dei titoli di sezione; `chat` (15/22) è dei messaggi della chat, dei titoli e delle righe. */
export const TEXT_SIZES: Readonly<Record<string, [number, number]>> = {
  label: [14, 20],
  caption: [12, 16],
  small: [13, 18],
  body: [14, 20],
  chat: [15, 22], bubble: [16, 23],
  reading: [16, 26],
  title: [20, 28],
  heading: [26, 34],
  page: [24, 32],
  figure: [30, 38]
}
/** Le distanze con un nome (px). */
export const NAMED_SPACING: Readonly<Record<string, number>> = {
  'page-margin': 28,
  'page-margin-narrow': 28,
  section: 32,
  'section-head': 12,
  block: 16,
  row: 52,
  'row-text': 40,
  'row-pad': 13,
  'row-gap': 12,
  control: 32,
  'control-sm': 32,
  'col-head': 46,
  'side-pad': 12,
  'row-inset': 8,
  'row-side': 34,
  'row-nav': 34,
  field: 38,
  chip: 30,
  icon: 18,
  'btn-inset': 14,
  'bubble-inset': 15,
  'chat-gap': 26,
  'chat-edge': 38,
  'chat-top': 68,
  'btn-gap': 7,
  'label-gap': 6,
  'nav-inset': 10,
  'item-pad': 9,
  'menu-pad': 5,
  'seg-pad': 3,
  hair: 2,
  'card-inset': 18,
  empty: 96,
  'side-section': 20,
  'side-group': 14
}
/** I raggi (px), dal più piccolo; il cerchio è `full`. */
export const RADII: Readonly<Record<string, number>> = { badge: 6, control: 8, button: 9, field: 10, segment: 11, menu: 12, choice: 13, surface: 14, composer: 18, dialog: 16 }
/** Le larghezze del contenuto (px). */
export const WIDTHS: Readonly<Record<string, number>> = { reading: 744, chat: 708, composer: 744, settings: 664, usage: 704, page: 804, wide: 924 }

/** Il valore di una variabile del tema nel CSS compilato (`--nome: valore;`). */
const themeValue = (css: string, name: string): string | null => {
  const m = new RegExp(`--${name.replace(/[-]/g, '\\-')}:\\s*([^;]+);`).exec(css)
  return m ? m[1]!.trim() : null
}

describe('DS1: i token di tipografia', () => {
  it('nove dimensioni con la loro interlinea, nel @theme di styles.css', () => {
    for (const [name, [size, line]] of Object.entries(TEXT_SIZES)) {
      expect(CSS, `--text-${name}`).toMatch(new RegExp(`--text-${name}:\\s*${size}px;`))
      expect(CSS, `--text-${name}--line-height`).toMatch(new RegExp(`--text-${name}--line-height:\\s*${line}px;`))
    }
    // nessuna DECIMA dimensione di testo nel tema
    const declared = [...CSS.matchAll(/--text-([a-z]+):/g)].map((m) => m[1])
    expect([...new Set(declared)].sort()).toEqual(Object.keys(TEXT_SIZES).sort())
    // label è testo normale: nessuna spaziatura delle lettere, peso 400
    expect(CSS).not.toMatch(/--text-label--letter-spacing:/)
    expect(CSS).toMatch(/--text-label--font-weight:\s*400;/)
    expect(CSS).toMatch(/--font-mono:\s*ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace;/)
  })

  it('compilate: ogni dimensione è una utility con la sua interlinea', async () => {
    const css = await compileRenderer(Object.keys(TEXT_SIZES).map((n) => `text-${n}`))
    for (const [name, [size, line]] of Object.entries(TEXT_SIZES)) {
      expect(themeValue(css, `text-${name}`)).toBe(`${size}px`)
      expect(themeValue(css, `text-${name}--line-height`)).toBe(`${line}px`)
      expect(css).toMatch(new RegExp(`\\.text-${name}\\s*\\{[^}]*font-size:\\s*var\\(--text-${name}\\)`))
      expect(css).toMatch(new RegExp(`\\.text-${name}\\s*\\{[^}]*line-height:\\s*var\\(--tw-leading,\\s*var\\(--text-${name}--line-height\\)\\)`))
    }
    expect(css).toMatch(/\.text-label\s*\{[^}]*font-weight:\s*var\(--tw-font-weight,\s*var\(--text-label--font-weight\)\)/)
    expect(css).not.toMatch(/\.text-label\s*\{[^}]*(font-family|text-transform|letter-spacing):/)
  })

  it('il default dell’interfaccia è text-body: 14/20 sul body (senza toccare la radice, che porta la scala dei 4 px)', () => {
    expect(CSS).toMatch(/@layer base\s*\{[\s\S]*?\bbody\s*\{[^}]*font-size:\s*var\(--text-body\);[^}]*line-height:\s*var\(--text-body--line-height\);/)
    // la radice resta a 16 px: la spaziatura di Tailwind è in rem
    expect(CSS).not.toMatch(/(:root|html)\s*\{[^}]*font-size:/)
  })

  it('il carattere del sistema per tutto (la pila di ChatGPT: ui-sans-serif prima, nessun font impacchettato), titoli compresi', () => {
    expect(CSS).toMatch(/--font-sans:\s*ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;/)
    expect(CSS).toMatch(/--font-display:\s*var\(--font-sans\);/)
    // nessun font impacchettato, nemmeno per i titoli
    expect(CSS).not.toMatch(/@fontsource/)
  })

  it('le taglie di Tailwind NON sono nel tema (text-xs, text-sm… non hanno più una dimensione propria)', () => {
    for (const size of ['xs', 'sm', 'base', 'lg', 'xl', '2xl']) {
      expect(CSS, `--text-${size}`).not.toMatch(new RegExp(`--text-${size}:`))
    }
  })
})

describe('DS1: le distanze con un nome', () => {
  it('i valori decisi, nel @theme static come variabili di spaziatura (valgono per ogni utility: p-, gap-, h-…)', async () => {
    const css = await compileRenderer(['p-section', 'gap-block', 'h-control', 'min-h-row'])
    for (const [name, px] of Object.entries(NAMED_SPACING)) {
      expect(CSS, `--spacing-${name}`).toMatch(new RegExp(`--spacing-${name}:\\s*${px}px;`))
      expect(themeValue(css, `spacing-${name}`), `compilata --spacing-${name}`).toBe(`${px}px`)
    }
    expect(css).toMatch(/\.p-section\s*\{[^}]*padding:\s*var\(--spacing-section\)/)
    expect(css).toMatch(/\.h-control\s*\{[^}]*height:\s*var\(--spacing-control\)/)
    expect(css).toMatch(/\.min-h-row\s*\{[^}]*min-height:\s*var\(--spacing-row\)/)
  })

  it('la scala di Tailwind resta quella (multipli di 4 px)', () => {
    expect(CSS).not.toMatch(/--spacing:\s/)
  })
})

describe('DS1: i raggi', () => {
  it('sette, uno per ruolo, più full — e le utility compilate', async () => {
    const css = await compileRenderer([...Object.keys(RADII).map((n) => `rounded-${n}`), 'rounded-full'])
    for (const [name, px] of Object.entries(RADII)) {
      expect(CSS, `--radius-${name}`).toMatch(new RegExp(`--radius-${name}:\\s*${px}px;`))
      expect(themeValue(css, `radius-${name}`), `compilata --radius-${name}`).toBe(`${px}px`)
      expect(css).toMatch(new RegExp(`\\.rounded-${name}\\s*\\{[^}]*border-radius:\\s*var\\(--radius-${name}\\)`))
    }
    expect(css).toMatch(/\.rounded-full\s*\{[^}]*border-radius:/)
  })
})

describe('DS1: le larghezze del contenuto', () => {
  it('quattro, una per tipo di pagina — come variabili e come max-w-', async () => {
    const css = await compileRenderer(Object.keys(WIDTHS).map((n) => `max-w-${n}`))
    for (const [name, px] of Object.entries(WIDTHS)) {
      expect(CSS, `--w-${name}`).toMatch(new RegExp(`--w-${name}:\\s*${px}px;`))
      expect(themeValue(css, `w-${name}`), `compilata --w-${name}`).toBe(`${px}px`)
      expect(css).toMatch(new RegExp(`\\.max-w-${name}\\s*\\{[^}]*max-width:\\s*var\\(--container-${name}\\)`))
      expect(themeValue(css, `container-${name}`)).toBe(`var(--w-${name})`)
    }
    // nessuna quinta larghezza
    expect([...new Set([...CSS.matchAll(/--w-([a-z]+):/g)].map((m) => m[1]))].sort()).toEqual(Object.keys(WIDTHS).sort())
  })
})

/** Le classi di fabbrica che il sistema NON usa (DS6): nel CSS compilato non generano più nessuna regola. */
export const FACTORY_CLASSES = [
  // le taglie di testo di Tailwind
  'text-xs', 'text-sm', 'text-base', 'text-lg', 'text-xl', 'text-2xl', 'text-3xl',
  // i raggi di fabbrica
  'rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-xl', 'rounded-2xl', 'rounded-3xl', 'rounded-4xl',
  // i pesi fuori da 400, 500, 600
  'font-thin', 'font-light', 'font-bold', 'font-extrabold', 'font-black',
  // le interlinee con nome e le spaziature delle lettere
  'leading-tight', 'leading-snug', 'leading-relaxed', 'leading-loose', 'tracking-tight', 'tracking-wide', 'tracking-normal'
]

describe('DS6: le misure di fabbrica sono fuori dal tema', () => {
  it('chi scrivesse una taglia, un raggio, un peso, un’interlinea o una spaziatura delle lettere di fabbrica non ottiene nulla', async () => {
    const css = await compileRenderer(FACTORY_CLASSES)
    // il sorgente le dichiara tutte morte: `initial` a ognuna delle cinque famiglie
    expect(CSS).toMatch(/@theme\s*\{[^}]*--text-\*:\s*initial;[^}]*--radius-\*:\s*initial;[^}]*--font-weight-\*:\s*initial;[^}]*--leading-\*:\s*initial;[^}]*--tracking-\*:\s*initial;/)
    // e il CSS compilato non ha nessuna regola per loro
    expect(deadClasses(css, FACTORY_CLASSES).sort()).toEqual([...FACTORY_CLASSES].sort())
  })
  it('restano le nove dimensioni, i raggi, i tre pesi, i caratteri — e nessun quarto peso', async () => {
    const vive = [...Object.keys(TEXT_SIZES).map((n) => `text-${n}`), ...Object.keys(RADII).map((n) => `rounded-${n}`), 'rounded-full', 'font-normal', 'font-medium', 'font-semibold', 'font-display', 'font-sans', 'font-mono']
    const css = await compileRenderer(vive)
    expect(deadClasses(css, vive)).toEqual([])
    for (const [name, value] of [['normal', 400], ['medium', 500], ['semibold', 600]] as const) {
      expect(themeValue(css, `font-weight-${name}`), `peso ${name}`).toBe(String(value))
    }
    const nomiDi = (variabile: string): string[] => [...new Set([...css.matchAll(new RegExp(`${variabile}-([a-z]+):`, 'g'))].map((m) => String(m[1])))].sort()
    expect(nomiDi('--font-weight')).toEqual(['medium', 'normal', 'semibold'])
    expect(nomiDi('--radius')).toEqual(Object.keys(RADII).sort())
  })
})
