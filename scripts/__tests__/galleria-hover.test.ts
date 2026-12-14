// 14/12 (chiusura della beta 2): L'HOVER AL PUNTO NEUTRO nella galleria — la
// lettura dell'hover, l'esito di uno scatto, lo scatto con l'hover fermo e il
// resoconto che la corsa conta. Il difetto (nella galleria intera del 14/12):
// barra-cassetto-chiaro uscita col cursore della chat ACCESO, e approvata
// così. La finestra della galleria è VERA: il puntatore di
// chi sta al Mac genera eventi del mouse del sistema, e uno caduto DOPO il
// punto neutro e dentro lo scatto rimette l'hover dov'è il puntatore vero.
// Le regole sono PURE (scripts/lib/galleria-ferma.mjs) e si provano con
// documento, elementi e funzioni FINTI: niente app, niente cattura.
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { esitoHover, hoverFerma, leggiHover, resocontoHover, scattoConHoverFermo, TENTATIVI_SCATTO } from '../lib/galleria-ferma.mjs'

const GALLERIA = readFileSync(fileURLToPath(new URL('../galleria.mjs', import.meta.url)), 'utf8')
const SONDA = readFileSync(fileURLToPath(new URL('../lib/sonda.mjs', import.meta.url)), 'utf8')
const LIB = readFileSync(fileURLToPath(new URL('../lib/galleria-ferma.mjs', import.meta.url)), 'utf8')

// ---- il documento FINTO: quel poco che la lettura dell'hover tocca ----
const salvati = ['document'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const)
afterEach(() => { for (const [k, d] of salvati) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k] } })

type Elemento = { nodeType: 1; tagName: string; attributi: Record<string, string>; children: Elemento[]; parentElement: Elemento | null; getAttribute: (n: string) => string | null }
const el = (tagName: string, attributi: Record<string, string> = {}, children: Elemento[] = []): Elemento => {
  const e: Elemento = { nodeType: 1, tagName, attributi, children, parentElement: null, getAttribute: (n) => attributi[n] ?? null }
  for (const c of children) c.parentElement = e
  return e
}
const PUNTO = { x: 1277, y: 3 }
type Documento = { striscia: Elemento; chat: Elemento; altroNelMain: Elemento; altroNelCorpo: Elemento; sotto: Elemento | null; hover: Elemento | null }
let doc: Documento
/**
 * Il documento finto dell'hover: la striscia trascinabile in cima (il punto
 * neutro), la chat, e due div senza nome in due posti diversi. `sotto` è
 * l'elemento sotto il punto neutro, `hover` l'elemento in fondo alla catena
 * di :hover (null: il puntatore fuori dalla pagina).
 */
const documento = () => {
  const striscia = el('span')
  const paragrafo = el('p')
  const chat = el('div', { 'data-testid': 'chat' }, [paragrafo])
  const altroNelMain = el('div')
  const main = el('main', {}, [chat, altroNelMain])
  const altroNelCorpo = el('div')
  const body = el('body', {}, [el('header', {}, [el('div', { 'data-testid': 'titlebar' }, [striscia])]), main, altroNelCorpo])
  el('html', {}, [body])
  doc = { striscia, chat: paragrafo, altroNelMain, altroNelCorpo, sotto: striscia, hover: striscia }
  Object.defineProperty(globalThis, 'document', {
    configurable: true, writable: true,
    value: {
      elementFromPoint: () => doc.sotto,
      // la catena com'è nella pagina: dagli antenati all'elemento in hover
      querySelectorAll: (q: string) => {
        if (q !== ':hover') return []
        const catena: Elemento[] = []
        for (let e = doc.hover; e; e = e.parentElement) catena.unshift(e)
        return catena
      }
    }
  })
  return doc
}
/** La pagina finta valuta l'espressione come fa il motore (Runtime.evaluate: il corpo di una funzione async). */
const pagina = (): { eval: (expr: string) => Promise<unknown> } => ({ eval: (expr) => new Function(`return (async () => { ${expr} })()`)() as Promise<unknown> })

describe('l\'hover al punto neutro (hoverFerma, dentro la pagina)', () => {
  it('al neutro: in fondo alla catena di :hover c\'è l\'elemento sotto il punto, e la firma dice il suo posto', () => {
    documento()
    expect(hoverFerma(PUNTO)()).toEqual({ neutro: true, firma: 'html:1>body:1>header:1>div:1[titlebar]>span:1' })
  })

  it('un evento del mouse vero ha messo l\'hover sulla chat (il difetto di barra-cassetto-chiaro): non è neutro, e la firma dice dove', () => {
    documento()
    doc.hover = doc.chat
    expect(hoverFerma(PUNTO)()).toEqual({ neutro: false, firma: 'html:1>body:1>main:1>div:1[chat]>p:1' })
  })

  it('nessun elemento in hover (il puntatore fuori dalla pagina): non è neutro, la firma è «nessuno»', () => {
    documento()
    doc.hover = null
    expect(hoverFerma(PUNTO)()).toEqual({ neutro: false, firma: 'nessuno' })
  })

  it('nessun elemento sotto il punto neutro (il punto fuori dalla pagina): non è neutro', () => {
    documento()
    doc.sotto = null
    expect(hoverFerma(PUNTO)()).toEqual({ neutro: false, firma: 'html:1>body:1>header:1>div:1[titlebar]>span:1' })
  })

  it('due div senza nome sono due posti diversi: la firma cambia se cambia l\'elemento', () => {
    const d = documento()
    doc.hover = d.chat.parentElement ?? null
    expect(hoverFerma(PUNTO)().firma).toBe('html:1>body:1>main:1>div:1[chat]')
    doc.hover = d.altroNelMain
    expect(hoverFerma(PUNTO)().firma).toBe('html:1>body:1>main:1>div:2')
    doc.hover = d.altroNelCorpo
    expect(hoverFerma(PUNTO)().firma).toBe('html:1>body:1>div:1')
  })

  it('leggiHover: la lettura nella pagina, com\'è, col punto che le si passa', async () => {
    documento()
    expect(await leggiHover(pagina(), PUNTO)).toEqual({ neutro: true, firma: 'html:1>body:1>header:1>div:1[titlebar]>span:1' })
    doc.hover = doc.chat
    expect(await leggiHover(pagina(), PUNTO)).toEqual({ neutro: false, firma: 'html:1>body:1>main:1>div:1[chat]>p:1' })
  })
})

type Lettura = { neutro: boolean; firma: string }
const NEUTRA: Lettura = { neutro: true, firma: 'striscia' }
const SULLA_CHAT: Lettura = { neutro: false, firma: 'chat' }

describe('l\'esito di uno scatto per l\'hover (esitoHover)', () => {
  it('al neutro prima e dopo lo scatto: vale', () => {
    expect(esitoHover({ prima: NEUTRA, dopo: NEUTRA, scatto: 1 })).toEqual({ esito: 'ok' })
    expect(esitoHover({ prima: NEUTRA, dopo: NEUTRA, scatto: TENTATIVI_SCATTO })).toEqual({ esito: 'ok' })
  })

  it('l\'hover è cambiato dentro lo scatto (un evento vero caduto lì in mezzo): si rifà, col letto prima → dopo', () => {
    expect(esitoHover({ prima: NEUTRA, dopo: SULLA_CHAT, scatto: 1 })).toEqual({ esito: 'riprova', motivo: 'l\'hover è cambiato tra il punto neutro e lo scatto: striscia → chat' })
    expect(esitoHover({ prima: NEUTRA, dopo: SULLA_CHAT, scatto: TENTATIVI_SCATTO })).toEqual({ esito: 'rossa', motivo: `l'hover è cambiato tra il punto neutro e lo scatto: striscia → chat (${TENTATIVI_SCATTO} scatti di fila)` })
  })

  it('l\'hover non era al neutro neanche prima dello scatto (l\'evento è caduto tra il neutro e la lettura): si rifà, e non si scatta', () => {
    expect(esitoHover({ prima: SULLA_CHAT, dopo: SULLA_CHAT, scatto: 1 })).toEqual({ esito: 'riprova', motivo: 'l\'hover non è al punto neutro prima dello scatto: chat' })
    expect(esitoHover({ prima: SULLA_CHAT, dopo: NEUTRA, scatto: TENTATIVI_SCATTO })).toEqual({ esito: 'rossa', motivo: `l'hover non è al punto neutro prima dello scatto: chat (${TENTATIVI_SCATTO} scatti di fila)` })
  })
})

/**
 * Lo scatto FINTO: le mosse in ordine, e gli eventi del mouse veri dove dice il
 * test — `dopoNeutro`: il tentativo in cui uno cade tra il neutro e la prima
 * lettura; `nelloScatto`: quello in cui cade dentro lo scatto.
 */
const scattoFinto = ({ dopoNeutro = [] as number[], nelloScatto = [] as number[] } = {}) => {
  const mosse: string[] = []
  let hover = NEUTRA
  let n = 0
  return {
    mosse,
    neutro: async () => { n++; mosse.push('neutro'); hover = dopoNeutro.includes(n) ? SULLA_CHAT : NEUTRA; return PUNTO },
    frame: async () => { mosse.push('frame') },
    leggi: async () => { mosse.push('leggi'); return hover },
    fotografa: async () => { mosse.push('scatto'); if (nelloScatto.includes(n)) hover = SULLA_CHAT; return { data: `png-${n}` } }
  }
}
const TUTTE_LE_MOSSE = ['neutro', 'frame', 'leggi', 'scatto', 'leggi']

describe('lo scatto con l\'hover al neutro (scattoConHoverFermo, fuori dalla pagina)', () => {
  it('tutto fermo: UN tentativo — neutro → due frame → lettura → scatto → lettura', async () => {
    const f = scattoFinto()
    const r = await scattoConHoverFermo(f) as { png: { data: string }; esito: { esito: string }; tentativi: number; riprese: unknown[] }
    expect(r).toEqual({ png: { data: 'png-1' }, esito: { esito: 'ok' }, tentativi: 1, riprese: [] })
    expect(f.mosse).toEqual(TUTTE_LE_MOSSE)
  })

  it('un evento vero DENTRO lo scatto: lo scatto si rifà col puntatore rimesso al neutro, e il PNG è quello pulito', async () => {
    const f = scattoFinto({ nelloScatto: [1] })
    const r = await scattoConHoverFermo(f) as { png: { data: string }; esito: { esito: string }; tentativi: number; riprese: { scatto: number; motivo: string }[] }
    expect(r.png).toEqual({ data: 'png-2' })
    expect(r.esito).toEqual({ esito: 'ok' })
    expect(r.tentativi).toBe(2)
    expect(r.riprese).toEqual([{ scatto: 1, motivo: 'l\'hover è cambiato tra il punto neutro e lo scatto: striscia → chat' }])
    expect(f.mosse).toEqual([...TUTTE_LE_MOSSE, ...TUTTE_LE_MOSSE])
  })

  it('l\'evento vero cade tra il neutro e la lettura (due volte): quegli scatti non valgono, il terzo sì — e il PNG è quello', async () => {
    const f = scattoFinto({ dopoNeutro: [1, 2] })
    const r = await scattoConHoverFermo(f) as { png: { data: string }; esito: { esito: string }; tentativi: number; riprese: { scatto: number; motivo: string }[] }
    expect(r).toMatchObject({ png: { data: 'png-3' }, esito: { esito: 'ok' }, tentativi: 3 })
    expect(r.riprese).toEqual([
      { scatto: 1, motivo: 'l\'hover non è al punto neutro prima dello scatto: chat' },
      { scatto: 2, motivo: 'l\'hover non è al punto neutro prima dello scatto: chat' }
    ])
    expect(f.mosse).toEqual([...TUTTE_LE_MOSSE, ...TUTTE_LE_MOSSE, ...TUTTE_LE_MOSSE])
  })

  it('chi sta al Mac non smette (un evento in ogni scatto): TENTATIVI_SCATTO tentativi, poi ROSSA col motivo — e il PNG dell\'ultimo scatto c\'è (la cattura esce com\'è)', async () => {
    const f = scattoFinto({ nelloScatto: [1, 2, 3] })
    const r = await scattoConHoverFermo(f) as { png: { data: string }; esito: { esito: string; motivo: string }; tentativi: number; riprese: unknown[] }
    expect(r.esito).toEqual({ esito: 'rossa', motivo: `l'hover è cambiato tra il punto neutro e lo scatto: striscia → chat (${TENTATIVI_SCATTO} scatti di fila)` })
    expect(r.tentativi).toBe(TENTATIVI_SCATTO)
    expect(r.riprese).toHaveLength(TENTATIVI_SCATTO - 1)
    expect(r.png).toEqual({ data: `png-${TENTATIVI_SCATTO}` })
    expect(f.mosse.filter((m) => m === 'scatto')).toHaveLength(TENTATIVI_SCATTO)
  })

  it('se neanche il neutro tiene, per TENTATIVI_SCATTO volte: ROSSA col motivo letto PRIMA dello scatto — e il PNG esce lo stesso', async () => {
    const f = scattoFinto({ dopoNeutro: [1, 2, 3] })
    const r = await scattoConHoverFermo(f) as { png: { data: string }; esito: { esito: string; motivo: string }; tentativi: number; riprese: unknown[] }
    expect(r.esito).toEqual({ esito: 'rossa', motivo: `l'hover non è al punto neutro prima dello scatto: chat (${TENTATIVI_SCATTO} scatti di fila)` })
    expect(r.tentativi).toBe(TENTATIVI_SCATTO)
    expect(r.riprese).toHaveLength(TENTATIVI_SCATTO - 1)
    expect(r.png).toEqual({ data: `png-${TENTATIVI_SCATTO}` })
  })
})

describe('il resoconto che la corsa conta (resocontoHover)', () => {
  it('senza cattura ancora fatta: niente', () => {
    expect(resocontoHover(null)).toEqual({ riprese: 0, errore: null })
  })

  it('al primo scatto: nessuna ripresa, nessun errore', () => {
    expect(resocontoHover({ nome: 'chat-chiaro.png', esito: 'ok', motivo: null, tentativi: 1 })).toEqual({ riprese: 0, errore: null })
  })

  it('una ripresa e poi lo scatto pulito: la ripresa si CONTA lo stesso (è un evento vero caduto in uno scatto), e non è un errore', () => {
    expect(resocontoHover({ nome: 'barra-cassetto-chiaro.png', esito: 'ok', motivo: null, tentativi: 2 })).toEqual({ riprese: 1, errore: null })
  })

  it('rossa dopo TENTATIVI_SCATTO scatti: le riprese e il motivo da scrivere tra gli errori della scena', () => {
    expect(resocontoHover({ nome: 'barra-cassetto-chiaro.png', esito: 'rossa', motivo: 'l\'hover è cambiato tra il punto neutro e lo scatto: a → b (3 scatti di fila)', tentativi: TENTATIVI_SCATTO })).toEqual({
      riprese: TENTATIVI_SCATTO - 1,
      errore: 'l\'hover non è rimasto al punto neutro: l\'hover è cambiato tra il punto neutro e lo scatto: a → b (3 scatti di fila)'
    })
  })
})

describe('il motore (lib/sonda.mjs): s.cattura mette il puntatore al neutro DENTRO lo scatto, con l\'hover letto prima e dopo', () => {
  const da = SONDA.indexOf('cattura: async (percorso) => {')
  const fine = SONDA.indexOf('screenshotRaw: ', da)

  it('assesta → lo scatto con l\'hover fermo → il file del PNG, in quest\'ordine; lo screenshot è DENTRO lo scatto, UNA volta sola', () => {
    expect(da).toBeGreaterThan(0)
    const corpo = SONDA.slice(da, fine)
    const assesta = corpo.indexOf('await s.assesta()')
    const scatto = corpo.indexOf('scattoConHoverFermo({')
    const file = corpo.indexOf("writeFileSync(percorso, Buffer.from(png.data, 'base64'))")
    expect(assesta).toBeGreaterThan(0)
    expect(scatto).toBeGreaterThan(assesta)
    expect(file).toBeGreaterThan(scatto)
    // il puntatore non si mette al neutro PRIMA e poi si scatta: lo fa lo scatto stesso, e lo controlla
    expect(corpo).not.toMatch(/await s\.puntatoreNeutro\(\)/)
    expect(corpo.match(/Page\.captureScreenshot/g)).toHaveLength(1)
    expect(corpo).toContain("fotografa: () => cdp.send('Page.captureScreenshot', { format: 'png' })")
  })

  it('lo scatto riceve le funzioni del motore: il neutro, i due frame, la lettura dell\'hover nella pagina', () => {
    const corpo = SONDA.slice(da, fine)
    expect(corpo).toContain('neutro: s.puntatoreNeutro,')
    expect(corpo).toContain('frame: s.dueFrame,')
    expect(corpo).toContain('leggi: (punto) => leggiHover(s, punto),')
    expect(SONDA).toContain("import { TENTATIVI_SCATTO, leggiHover, scattoConHoverFermo } from './galleria-ferma.mjs'")
  })

  it('dopo lo scatto il motore lascia l\'esito dell\'ultima cattura (s.hover().ultima: nome, esito, motivo, tentativi) e conta le riprese', () => {
    const corpo = SONDA.slice(da, fine)
    expect(corpo).toContain('hover.ultima = { nome, esito: esito.esito, motivo: esito.motivo ?? null, tentativi }')
    expect(corpo).toContain('hover.riprese += riprese.length')
    expect(SONDA).toContain('hover: () => hover,')
  })

  it('due frame è una funzione del motore, usata dall\'assestamento e dallo scatto', () => {
    // l'assestamento lo chiama; lo scatto lo riceve come funzione (frame: s.dueFrame)
    expect(SONDA.match(/s\.dueFrame\b/g)).toHaveLength(2)
    expect(SONDA).toContain('await s.dueFrame()')
    expect(SONDA).toContain('dueFrame: async () => s.eval(')
  })
})

describe('la galleria: ogni scatto di s.cattura ha il suo controllo dell\'hover, e la corsa conta le riprese', () => {
  it('nelle scene: il controllo SUBITO dopo s.cattura (l\'ultima cattura si legge subito), salvo le scene con il puntatore sulla scena', () => {
    expect(GALLERIA).toContain('else await s.cattura(percorso)\n')
    const lettura = GALLERIA.indexOf('const hoverErrore = hover ? null : hoverAlNeutro(page, w, tema, s.hover().ultima)')
    // e viene prima dell'esito di scena, che è quello che può far ripetere la scena
    const esito = GALLERIA.indexOf("const esito = ferma ? esitoScatto(", lettura)
    expect(lettura).toBeGreaterThan(0)
    expect(esito).toBeGreaterThan(lettura)
  })

  it('nelle scene: il rosso dell\'hover si scrive SOLO se lo scatto resta — uno scatto che si rifà per la firma o per il focus non lascia il suo', () => {
    // dopo l\'esito: chi ha detto «riprova» è già uscito con continue; il rosso della firma o del focus e quello dell\'hover si scrivono insieme, poi si esce
    expect(GALLERIA).toContain("if (esito.esito === 'rossa') errori.push(esito.motivo)\n    if (hoverErrore) errori.push(hoverErrore)\n    break\n")
  })

  it('nella guida: il controllo DOPO la cattura e PRIMA di dichiarare la scena', () => {
    const cattura = GALLERIA.indexOf('await s.cattura(percorso)\n    const hoverErrore = hoverAlNeutro(guida, 1280, tema, s.hover().ultima)\n    if (hoverErrore) erroriGuida.push(hoverErrore)\n')
    const rossa = GALLERIA.indexOf('if (erroriGuida.length) esiti.push(', cattura)
    expect(cattura).toBeGreaterThan(0)
    expect(rossa).toBeGreaterThan(cattura)
  })

  it('il resoconto passa dalla regola pura, e le riprese finiscono nel conto e nella riga della corsa', () => {
    expect(GALLERIA).toContain('const { riprese, errore } = resocontoHover(hover)')
    expect(GALLERIA).toContain('attese.hover += riprese')
    expect(GALLERIA).toContain('attese.perHover.add(`${page.id} ${w}/${tema}`)')
    expect(GALLERIA).toContain('return errore')
    expect(GALLERIA).toContain('l\'hover: ${attese.hover} riprese')
    // la galleria legge l\'esito dal motore: le funzioni che girano nella pagina restano nella libreria
    expect(GALLERIA).not.toMatch(/scattoConHoverFermo|leggiHover|hoverFerma/)
  })

  it('la lettura dell\'hover entra nella pagina con toString: è il sorgente di una funzione che non chiama niente del modulo', () => {
    expect(hoverFerma.toString()).not.toMatch(/\bimport\b|exports?\./)
    expect(LIB).toContain('export const leggiHover = (s, punto) => s.eval(`return (${hoverFerma.toString()})(${JSON.stringify(punto)})()`)')
  })
})
