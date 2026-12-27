// Fase design (DS2): Button — il bottone UNICO dell'interfaccia, al posto delle
// pillole scritte a mano pagina per pagina («Aggiungi», «Riprova», le icone
// delle testate). Quattro varianti, due altezze (32 / 36 px), una forma
// con lo stesso raggio per tutti i ruoli, il solo-icona quadrato.
// Qui si prova la vista resa in node: classi dei token di DS1 (e, col CSS
// compilato da styles.css, nessuna classe morta), l'anello del fuoco solo da
// tastiera, le prop che passano, il clic VERO (capture.els, come
// ui-flat.test.ts), asChild e la className del chiamante che vince.
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { renderHtml, parseHtml, textOf, findAll, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'

const capture = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => {
      capture.els.push({ type, props })
      return m.jsxDEV!(type, props, ...rest)
    }
  }
})

const { Button, buttonVariants } = await import('../components/ui/button')

const classes = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter((t) => t !== '')
const has = (node: HtmlNode, cls: string): boolean => classes(node).includes(cls)
const first = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode => findAll(root, pred)[0]!
const render = (props: Record<string, unknown>, ...children: ReactNode[]): string => renderHtml(createElement(Button, props as never, ...children))
const tree = (html: string): HtmlNode => parseHtml(html)
const buttons = (html: string): HtmlNode[] => findAll(tree(html), (n) => n.tag === 'button')
const button = (html: string): HtmlNode => buttons(html)[0]!
const of = (props: Record<string, unknown>, ...children: ReactNode[]): string[] => classes(button(render(props, ...children)))

beforeEach(() => { capture.els.length = 0 })

/** Ciò che rende riconoscibile ogni variante: fondo, colore del testo, il passaggio del mouse. */
const FIRME: Record<string, string[]> = {
  primary: ['bg-primary', 'text-primary-foreground', 'hover:bg-primary-hover', 'font-medium', 'border-transparent'],
  secondary: ['border-input', 'text-foreground', 'hover:bg-accent', 'font-normal'],
  ghost: ['border-transparent', 'text-foreground', 'hover:bg-accent', 'font-normal'],
  destructive: ['border-input', 'text-destructive', 'hover:bg-accent', 'font-normal']
}
const VARIANTI = Object.keys(FIRME)

/** Le classi uguali per tutti i bottoni, qualunque variante, taglia e forma. */
const BASE = [
  'inline-flex', 'shrink-0', 'cursor-pointer', 'items-center', 'justify-center', 'gap-btn-gap', 'whitespace-nowrap', 'border', 'transition-colors',
  'disabled:pointer-events-none', 'disabled:opacity-45',
  // il testo è il default dell'interfaccia (14/20) e le icone 18 px
  'text-body', '[&_svg]:size-icon', '[&_svg]:shrink-0',
  'focus-visible:outline-2', 'focus-visible:outline-offset-2', 'focus-visible:outline-ring'
]

describe('DS2: Button — le varianti', () => {
  it.each([...VARIANTI, 'default'])('%s: le sue classi di fondo e colore, e nessuna delle altre varianti', (variante) => {
    const props = variante === 'default' ? {} : { variant: variante }
    const firma = FIRME[variante === 'default' ? 'primary' : variante]!
    const cls = of(props, 'Salva')
    for (const own of firma) expect(cls, own).toContain(own)
    for (const other of VARIANTI) {
      if (firma === FIRME[other]) continue
      for (const token of FIRME[other]!) {
        if (!firma.includes(token)) expect(cls, `${variante} non ha ${token} (è di ${other})`).not.toContain(token)
      }
    }
    // solo primary è PIENO: gli altri, da fermi, non hanno nessun colore di fondo
    const fondi = cls.filter((c) => /^bg-/.test(c))
    expect(fondi.sort()).toEqual(firma === FIRME.primary ? ['bg-primary'] : [])
  })

  it('le classi di base sono uguali per tutte le varianti, anche col solo-icona', () => {
    for (const variant of VARIANTI) {
      for (const icon of [false, true]) {
        const cls = of({ variant, icon, 'aria-label': 'x' }, createElement(X))
        for (const b of BASE) expect(cls, `${variant}${icon ? ' icona' : ''}: ${b}`).toContain(b)
        // la firma vale in ogni forma, e una sola volta: un colore, un peso, un bordo, un passaggio del mouse
        const firma = FIRME[variant]!.map((c) => (variant === 'ghost' && icon && c === 'text-foreground' ? 'text-muted-foreground' : c))
        for (const c of firma) expect(cls, `${variant}${icon ? ' icona' : ''}: ${c}`).toContain(c)
        expect(cls.filter((c) => /^font-/.test(c)), variant).toEqual([firma[3] === 'font-medium' ? 'font-medium' : 'font-normal'])
        expect(cls.filter((c) => /^hover:/.test(c)), variant).toEqual([firma[2]])
        expect(cls.filter((c) => /^border-/.test(c)), variant).toEqual([firma.find((c) => c.startsWith('border-'))])
        expect(cls.filter((c) => /^text-/.test(c) && c !== 'text-body'), variant).toEqual([firma[1]])
        expect(cls).not.toContain('outline-none')
      }
    }
  })

  it('nessuna classe morta: ogni classe che Button può mettere nell’HTML ha la sua regola nel CSS compilato da styles.css', async () => {
    // in node un nome sbagliato non si vede: h-controlsm starebbe nell'HTML e non farebbe nulla
    const tutte = new Set<string>()
    for (const variant of VARIANTI) {
      for (const size of ['sm', 'md']) {
        for (const icon of [false, true]) {
          for (const surface of ['card', 'page']) {
            const cls = of({ variant, size, icon, surface, 'aria-label': 'x' }, ...(icon ? [createElement(X)] : ['x']))
            for (const c of cls) tutte.add(c)
          }
        }
      }
    }
    expect(tutte.size).toBeGreaterThan(30)
    const css = await compileRenderer([...tutte])
    expect(deadClasses(css, tutte)).toEqual([])
    // il controllo non è vuoto: un nome sbagliato lo vede
    expect(deadClasses(css, [...tutte, 'h-controlsm'])).toEqual(['h-controlsm'])
  })
})

describe('DS2: Button — taglia e forma', () => {
  it('una sola altezza coi suoi due nomi (32 px) e 14 px ai lati — e nessun respiro verticale: l’altezza è la misura', () => {
    const sm = of({ size: 'sm' }, 'x')
    expect(sm).toContain('h-control-sm')
    expect(sm).toContain('px-btn-inset')
    expect(sm).not.toContain('h-control')
    for (const cls of [sm, of({}, 'x')]) expect(cls.filter((c) => /^px-/.test(c))).toEqual(['px-btn-inset'])
    for (const props of [{}, { size: 'md' }]) {
      const md = of(props, 'x')
      expect(md).toContain('h-control')
      expect(md).toContain('px-btn-inset')
      expect(md).not.toContain('h-control-sm')
    }
    expect(sm.concat(of({}, 'x')).filter((c) => /^py-|^pt-|^pb-/.test(c))).toEqual([])
  })

  it('tutte le azioni mantengono lo stesso raggio a ogni taglia e su ogni superficie', () => {
    for (const variant of VARIANTI) {
      for (const size of ['sm', 'md']) {
        for (const surface of ['page', 'card']) {
          const cls = of({ variant, size, surface }, 'x')
          expect(cls.filter(c => c.startsWith('rounded-'))).toEqual(['rounded-button'])
        }
      }
    }
  })

  it('il raggio resta identico anche in attesa o con azione disabilitata', () => {
    for (const variant of VARIANTI) {
      const cls = of({ variant, disabled: true, 'aria-busy': true }, 'x')
      expect(cls.filter(c => c.startsWith('rounded-'))).toEqual(['rounded-button'])
    }
  })

  it('solo icona: quadrato quanto alto (w- = h-), nessun respiro laterale; sm è 32 per 32', () => {
    const md = of({ icon: true, 'aria-label': 'Chiudi' }, createElement(X))
    expect(md).toContain('w-control')
    expect(md).toContain('h-control')
    expect(md.filter((c) => /^p[xytrbl]?-/.test(c))).toEqual([])
    // dentro c'è l'svg e nient'altro (né etichette, né spazi)
    const btn = button(render({ icon: true, 'aria-label': 'Chiudi' }, createElement(X)))
    expect(btn.children.map((c) => c.tag)).toEqual(['svg'])
    const sm = of({ icon: true, size: 'sm' }, createElement(X))
    expect(sm).toContain('w-control-sm')
    expect(sm).toContain('h-control-sm')
    expect(sm).not.toContain('w-control')
  })

  it('solo icona: ogni ruolo ha lo stesso raggio, quello dei controlli', () => {
    for (const variant of VARIANTI) {
      const cls = of({ variant, icon: true, 'aria-label': 'Chiudi' }, createElement(X))
      expect(cls.filter(c => c.startsWith('rounded-'))).toEqual(['rounded-control'])
    }
  })
})

describe('DS2: Button — fuoco, stato, attributi', () => {
  it('l’anello del fuoco SOLO da tastiera: le classi dell’anello sono tutte focus-visible:, nessuna classe focus: (scatterebbe anche al clic)', () => {
    for (const variant of VARIANTI) {
      const cls = of({ variant }, 'x')
      expect(cls.filter((c) => c.startsWith('focus-visible:')).sort(), variant).toEqual([
        'focus-visible:outline-2', 'focus-visible:outline-offset-2', 'focus-visible:outline-ring'
      ])
      expect(cls.filter((c) => c.split(':').includes('focus')), variant).toEqual([])
      // l'anello è l'outline stesso: spegnerlo (outline-none) lo toglierebbe
      expect(cls).not.toContain('outline-none')
    }
  })

  it('disabled passa attraverso al <button>', () => {
    expect(button(render({ disabled: true }, 'Salva')).attrs.disabled).toBe('')
    expect(button(render({}, 'Salva')).attrs.disabled).toBeUndefined()
  })

  it('type="button" di default: senza tipo un bottone dentro un form (il campo di scrittura) INVIA; il tipo dato da fuori resta il suo', () => {
    expect(button(render({}, 'x')).attrs.type).toBe('button')
    expect(button(render({ type: 'submit' }, 'x')).attrs.type).toBe('submit')
    expect(button(render({ type: 'reset' }, 'x')).attrs.type).toBe('reset')
  })

  it('le altre prop passano attraverso al <button> (nome accessibile, testid, titolo…)', () => {
    const btn = button(render({ 'aria-label': 'Aggiungi', 'data-testid': 'plugin-add', title: 'Plugin', tabIndex: 0, form: 'composer' }, 'x'))
    expect(btn.attrs['aria-label']).toBe('Aggiungi')
    expect(btn.attrs['data-testid']).toBe('plugin-add')
    expect(btn.attrs.title).toBe('Plugin')
    expect(btn.attrs.tabindex).toBe('0')
    expect(btn.attrs.form).toBe('composer')
    expect(textOf(btn)).toBe('x')
  })

  it('il clic chiama il VERO onClick del chiamante, con il suo evento', () => {
    const onClick = vi.fn()
    render({ onClick, 'data-testid': 'bottone' }, 'Salva')
    const captured = capture.els.find((e) => e.type === 'button' && e.props['data-testid'] === 'bottone')!
    const event = { type: 'click' }
    ;(captured.props.onClick as (e: unknown) => void)(event)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onClick).toHaveBeenCalledWith(event)
  })
})

describe('DS2: Button — asChild e className', () => {
  it('asChild: rende il FIGLIO (un link resta un link) con le classi del bottone; nessun bottone intorno, nessun tipo che non gli spetta', () => {
    const html = render({ asChild: true }, createElement('a', { href: '/plugin', className: 'mt-2' }, 'Apri'))
    expect(buttons(html)).toEqual([])
    const link = first(tree(html), (n) => n.tag === 'a')
    expect(link.attrs.href).toBe('/plugin')
    expect(link.attrs.type).toBeUndefined()
    expect(textOf(link)).toBe('Apri')
    for (const cls of ['bg-primary', 'text-primary-foreground', 'rounded-button', 'h-control', 'text-body', 'mt-2']) {
      expect(has(link, cls), cls).toBe(true)
    }
  })

  it('asChild con un <button> figlio: riceve il type="button" di default, come il bottone suo', () => {
    expect(button(render({ asChild: true }, createElement('button', null, 'x'))).attrs.type).toBe('button')
  })

  it('className del chiamante viene DOPO le classi del bottone e vince su ciò che sovrascrive (forma, altezza, respiro, colori): una classe sola per cosa', () => {
    const cls = of({ className: 'rounded-control h-control-sm px-3 bg-destructive text-destructive-foreground mt-2' }, 'x')
    expect(cls.indexOf('mt-2')).toBeGreaterThan(cls.indexOf('hover:bg-primary-hover'))
    for (const c of ['rounded-control', 'h-control-sm', 'px-3', 'bg-destructive', 'text-destructive-foreground', 'mt-2']) {
      expect(cls, c).toContain(c)
    }
    for (const c of ['rounded-button', 'h-control', 'px-btn-inset', 'bg-primary', 'text-primary-foreground']) {
      expect(cls, `non più ${c}`).not.toContain(c)
    }
    // ciò che il chiamante non tocca resta
    expect(cls).toContain('text-body')
    expect(cls).toContain('hover:bg-primary-hover')
  })

  it('className può cambiare la taglia del testo: text-caption vince su text-body, il colore della variante resta', () => {
    const cls = of({ className: 'text-caption' }, 'x')
    expect(cls).toContain('text-caption')
    expect(cls).not.toContain('text-body')
    expect(cls).toContain('text-primary-foreground')
  })

  it('buttonVariants da solo dà le classi del bottone, con il raggio comune', () => {
    const variantOf = (props: Record<string, unknown>): string[] => (buttonVariants(props as never) ?? '').split(/\s+/)
    expect(variantOf({ variant: 'primary' })).toContain('rounded-button')
    expect(variantOf({ variant: 'secondary' })).toContain('rounded-button')
    expect(variantOf({ variant: 'ghost', icon: true })).toContain('rounded-control')
    expect(variantOf({ variant: 'destructive', surface: 'card' })).toContain('rounded-button')
    expect(variantOf({ variant: 'secondary', size: 'sm' })).toContain('h-control-sm')
    expect(variantOf({ className: 'mt-2' })).toContain('mt-2')
  })
})

describe('K2 (fase conversione-chat): Button link — il bottone di PAROLE', () => {
  it('niente riquadro: in linea, senza altezza, respiro e peso suoi — e SENZA taglia: prende quella del testo in cui sta', () => {
    const cls = of({ variant: 'link' }, 'chiudi')
    for (const k of ['inline', 'h-auto', 'px-0', 'font-normal', 'whitespace-normal']) expect(cls, k).toContain(k)
    for (const k of ['inline-flex', 'h-control', 'h-control-sm', 'px-3', 'px-4', 'font-medium', 'whitespace-nowrap']) expect(cls, k).not.toContain(k)
    expect(cls.filter((c) => /^text-(?:caption|small|body|reading|title|page|xs|sm|base|lg|xl)$/.test(c))).toEqual([])
  })

  it('del colore del testo intorno, con una riga sotto che si scurisce al passaggio; mai un fondo', () => {
    const cls = of({ variant: 'link' }, 'x')
    for (const k of ['text-inherit', 'border-b', 'border-muted-foreground', 'hover:border-foreground']) expect(cls, k).toContain(k)
    expect(cls.filter((c) => c.startsWith('bg-'))).toEqual([])
  })

  it('le quattro varianti a riquadro restano com’erano: il testo è il corpo (14/20), con o senza icona', () => {
    for (const variant of VARIANTI) for (const icon of [false, true]) expect(of({ variant, icon, 'aria-label': 'x' }, ...(icon ? [createElement(X)] : ['x']))).toContain('text-body')
  })

  it('asChild veste un link: resta un <a> con le classi del bottone di parole — nessun bottone intorno', () => {
    const html = render({ variant: 'link', asChild: true }, createElement('a', { href: 'https://example.it', 'data-testid': 'link' }, 'repository'))
    expect(buttons(html)).toHaveLength(0)
    const a = first(tree(html), (n) => n.attrs['data-testid'] === 'link')
    expect(a.tag).toBe('a')
    for (const k of ['text-inherit', 'border-b', 'border-muted-foreground', 'hover:border-foreground', 'rounded-none', 'inline', 'h-auto']) expect(classes(a), k).toContain(k)
  })

  it('nessuna classe morta', async () => {
    const tutte = new Set<string>()
    for (const size of ['sm', 'md']) for (const c of of({ variant: 'link', size }, 'x')) tutte.add(c)
    const css = await compileRenderer([...tutte])
    expect(deadClasses(css, [...tutte])).toEqual([])
  })
})

describe('Button surface — il bottone è lo stesso dentro e fuori da una card', () => {
  it('surface non cambia nessuna variante', () => {
    for (const variant of [...VARIANTI, 'link']) {
      expect(of({ variant, surface: 'card' }, 'x'), variant).toEqual(of({ variant }, 'x'))
      expect(buttonVariants({ variant, surface: 'card' } as never), variant).toBe(buttonVariants({ variant } as never))
    }
    // il secondario dentro una card si riconosce dal bordo, senza un fondo
    const cls = of({ variant: 'secondary', surface: 'card' }, 'Scarta')
    for (const k of ['border-input', 'text-foreground', 'hover:bg-accent', 'h-control', 'rounded-button', 'text-body', 'font-normal']) expect(cls, k).toContain(k)
    expect(cls.filter((c) => /^bg-/.test(c))).toEqual([])
  })

  it('nessuna classe morta', async () => {
    const tutte = new Set<string>(of({ variant: 'secondary', surface: 'card' }, 'x'))
    const css = await compileRenderer([...tutte])
    expect(deadClasses(css, [...tutte])).toEqual([])
  })
})
