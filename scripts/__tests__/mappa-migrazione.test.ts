// Fase migrazione-catalogo (M0): la prova della mappa (scripts/migrazione/
// mappa.mjs) e della lettura del catalogo (catalogo.mjs), su file d'esempio
// piccoli — uno statico, uno dinamico — più la CLI sul repo vero.
// La mappa conta con le regole della guardia (tetto-regole.ts): la somma delle
// voci deve essere violazioniDi(testo), voce per voce.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AREE, areaDi, formaDi, mappaDiFile, pesoTetto, sintesi } from '../migrazione/mappa.mjs'
import { classiDelCatalogo, prodottiDelSorgente } from '../migrazione/catalogo.mjs'
import { report } from '../migrazione/report.mjs'
import { occorrenzeDi, violazioniDi } from '../../src/__tests__/guardie/tetto-regole'

const ROOT = join(import.meta.dirname, '..', '..')
const SCRIPT = join(ROOT, 'scripts', 'migrazione', 'mappa.mjs')

// Un file STATICO: le classi scritte in un attributo, un tag a mano con e senza classi, un tag in un commento.
const STATICO = [
  'export function Riga({ nome }: { nome: string }) {',
  '  return (',
  '    <div className="flex items-center gap-1 rounded-surface bg-card p-2 text-small text-muted-foreground">',
  '      <span className="shrink-0 text-caption text-destructive">{nome}</span>',
  '      <button className="rounded-full bg-primary px-2 py-1 text-white">Apri</button>',
  '      <input className="h-control w-full" placeholder="Cerca" />',
  '      {/* <button className="bg-card">un commento, non un elemento</button> */}',
  '    </div>',
  '  )',
  '}',
  ''
].join('\n')

// Un file DINAMICO: cn() con condizioni e variabili (anche attraverso una costante), un template, espressioni senza cn (M1+M2: la guardia le conta).
const DINAMICO = [
  "const TONO = { ok: 'text-chart-2', no: 'text-destructive' }",
  '',
  'export function Riga({ aperto, tono, className }: { aperto: boolean; tono: string; className?: string }) {',
  "  const cls = cn('rounded-control p-1', aperto && 'bg-muted', TONO[tono])",
  '  return (',
  '    <li className={cls}>',
  "      <span className={aperto ? 'text-destructive' : 'text-muted-foreground'}>{tono}</span>",
  "      <p className={cn('text-small', className)}>{tono}</p>",
  '      <a className={`mt-1 ${aperto ? "bg-card" : ""}`}>vai</a>',
  '      <button className={aperto ? "bg-card" : "outline-none"}>vai</button>',
  '    </li>',
  '  )',
  '}',
  ''
].join('\n')

// Un catalogo in miniatura, con le forme del vero: tabelle di varianti, una condizione, il className del chiamante.
const CATALOGO = [
  "const TAGLIE = { piccola: 'text-caption', grande: 'text-title' }",
  "const TONI = { neutro: '', rosso: 'text-destructive' }",
  "export function Etichetta({ taglia = 'piccola', tono = 'neutro', grasso, className }: { taglia?: 'piccola' | 'grande'; tono?: 'neutro' | 'rosso'; grasso?: boolean; className?: string }) {",
  "  return <span className={cn('min-w-0 rounded-control', TAGLIE[taglia], TONI[tono], grasso && 'font-semibold', className)} />",
  '}',
  'export function Fissa() {',
  '  return <div className="bg-card p-2" />',
  '}',
  'export function NonLetta({ x }: { x: string }) {',
  "  return <div className={cn('bg-card', STILE[x])} />",
  '}',
  ''
].join('\n')

// Quattro elementi contro quel catalogo: identico, «manca» per le classi, «manca» per il tag, «quasi».
const CON_CATALOGO = [
  'export const A = () => <span className="flex min-w-0 rounded-control text-caption text-destructive">a</span>',
  'export const B = () => <span className="text-caption text-destructive">b</span>',
  'export const C = () => <p className="min-w-0 rounded-control text-caption">c</p>',
  'export const D = () => <span className="rounded-control text-destructive text-title">d</span>',
  ''
].join('\n')

const somma = (m: { voci: { peso: number; tagAMano: boolean }[]; nonLocalizzate: { conta: boolean }[] }) =>
  m.voci.reduce((s, v) => s + pesoTetto(v), 0) + m.nonLocalizzate.filter((o) => o.conta).length

describe('migrazione-catalogo M0: la mappa di un file', () => {
  it('il file statico: ogni elemento col suo tag, la sua riga, le classi visive e quelle di disposizione', () => {
    const m = mappaDiFile(STATICO, 'esempio.tsx')
    expect(m.voci.map((v) => [v.riga, v.tag, v.tagAMano, v.statico, v.forma, v.visive, v.disposizione, v.peso])).toEqual([
      [3, 'div', false, true, 'stringa', ['bg-card', 'p-2', 'rounded-surface', 'text-muted-foreground', 'text-small'], ['flex', 'gap-1', 'items-center'], 5],
      [4, 'span', false, true, 'stringa', ['text-caption', 'text-destructive'], ['shrink-0'], 2],
      [5, 'button', true, true, 'stringa', ['bg-primary', 'px-2', 'py-1', 'rounded-full', 'text-white'], [], 5],
      [6, 'input', true, true, 'stringa', [], ['h-control', 'w-full'], 0]
    ])
    // il <button> nel commento (riga 7) non è un elemento: la guardia conta gli elementi veri (M1+M2), non cuenta più né quello né il suo className
    expect(m.nonLocalizzate).toEqual([])
    expect(m.tetto).toBe(violazioniDi(STATICO))
    expect(somma(m)).toBe(m.tetto)
    expect(m.nonContate).toEqual([])
    expect(m.nonViste).toEqual([])
  })

  it('il file dinamico: cn con condizioni e variabili, il template, e ciò che la guardia non vede', () => {
    const m = mappaDiFile(DINAMICO, 'esempio.tsx')
    const perRiga = (riga: number) => m.voci.find((v) => v.riga === riga)!
    // le classi stanno in una costante (riga 4): la voce è l'elemento (riga 6), le occorrenze restano dove sono scritte
    expect(perRiga(6)).toMatchObject({ tag: 'li', statico: false, forma: 'variabile: cn+condizione+variabile', visive: ['bg-muted', 'p-1', 'rounded-control'], peso: 3, righe: [4] })
    // espressioni senza cn(): la guardia conta le classi scritte come espressioni (la correzione di M1+M2)
    expect(perRiga(7)).toMatchObject({ tag: 'span', statico: false, forma: 'espressione', visive: ['text-destructive', 'text-muted-foreground'], peso: 2, righe: [7] })
    expect(perRiga(8)).toMatchObject({ tag: 'p', statico: false, forma: 'cn+className', visive: ['text-small'], peso: 1 })
    expect(perRiga(9)).toMatchObject({ tag: 'a', statico: false, forma: 'template con espressioni', visive: ['bg-card'], peso: 1, righe: [9] })
    // il tag a mano conta uno anche senza classi contate; qui le classi del bottone sono contate pure loro
    expect(perRiga(10)).toMatchObject({ tag: 'button', tagAMano: true, visive: ['bg-card', 'outline-none'], peso: 2, righe: [10] })
    expect(m.voci).toHaveLength(5)
    expect(m.tetto).toBe(violazioniDi(DINAMICO))
    expect(somma(m)).toBe(m.tetto)
    expect(m.nonLocalizzate).toEqual([])
    // dentro className e cn la guardia non lascia più niente fuori; fuori da className e cn restano le due della tabella TONO
    expect(m.nonContate).toEqual([])
    expect(m.nonViste.map((o) => o.classe)).toEqual(['text-chart-2', 'text-destructive'])
  })

  it('la guardia conta gli elementi veri: un tag in un commento o in una stringa non è un elemento', () => {
    const testo = [
      '// <button className="bg-card">in un commento</button>',
      "const html = '<input className=\"p-2\">'",
      'export const A = () => <>',
      '  <p className={`mt-1 ${aperto ? "bg-card" : ""}`}>x</p>',
      '  <select className={aperto ? "text-small" : "text-body"} />',
      '</>',
    ].join('\n')
    const occorrenze = occorrenzeDi(testo).filter((o) => o.conta)
    // nell'ordine del sorgente: il `<` del tag viene prima delle sue classi
    expect(occorrenze.map((o) => `${o.tipo} ${o.classe}`)).toEqual(['className bg-card', 'tag select', 'className text-small', 'className text-body'])
    expect(violazioniDi(testo)).toBe(4)
  })

  it('la forma dice statico o dinamico', () => {
    expect(formaDi({ type: 'StringLiteral' })).toEqual({ statico: true, forma: 'stringa' })
    expect(AREE.map((a) => a.nome)).toEqual(['shell', 'squadra', 'impostazioni', 'elenchi', 'chat e card'])
    expect(areaDi('src/renderer/src/App.tsx')).toBe('shell')
    expect(areaDi('src/renderer/src/components/settings/ModelsPage.tsx')).toBe('impostazioni')
    expect(areaDi('components/Chat.tsx')).toBe('chat e card')
  })
})

describe('migrazione-catalogo M0: il catalogo letto dal sorgente', () => {
  it('le varianti valutate con cn vero, ogni prodotto col suo nome; chi non si legge lo dice', () => {
    const letti = prodottiDelSorgente(CATALOGO)
    expect(letti.map((o) => [o.nome, o.stato, o.tag, o.prodotti.length])).toEqual([
      ['Etichetta', 'letto', 'span', 8],   // 2 taglie × 2 toni × (grasso sì o no): i prodotti sono 8
      ['Fissa', 'letto', 'div', 1],
      ['NonLetta', 'non letto', 'div', 0]
    ])
    const rossa = letti[0]!.prodotti.find((p) => p.etichetta === 'tono="rosso"')!
    expect(rossa.classi).toEqual(['min-w-0', 'rounded-control', 'text-caption', 'text-destructive'])
    expect(rossa.visive).toEqual(['rounded-control', 'text-caption', 'text-destructive'])
    // la variante non data non compare nel nome; quella data sì, nell'ordine delle prop
    expect(letti[0]!.prodotti.map((p) => p.etichetta).sort()).toEqual(['', 'grasso', 'taglia="grande"', 'taglia="grande" grasso', 'taglia="grande" tono="rosso"', 'taglia="grande" tono="rosso" grasso', 'tono="rosso"', 'tono="rosso" grasso'].sort())
    expect(letti[0]!.prodotti.find((p) => p.etichetta === 'taglia="grande" tono="rosso"')!.props).toEqual({ taglia: 'grande', tono: 'rosso' })
    expect(letti[1]!.prodotti[0]).toMatchObject({ classi: ['bg-card', 'p-2'], etichetta: '', tag: 'div' })
    expect(letti[2]!.motivo).toContain('STILE')
  })

  it('la sintesi raggruppa gli insiemi identici e dice quale oggetto li rende: identico, quasi, manca', () => {
    const { voci } = mappaDiFile(CON_CATALOGO, 'esempio.tsx')
    const combinazioni = sintesi(voci, prodottiDelSorgente(CATALOGO))
    expect(combinazioni.map((g) => [g.chiave, g.numero, g.peso, g.catalogo.coperte, g.catalogo.quasi, g.catalogo.mancano])).toEqual([
      ['rounded-control text-caption text-destructive', 1, 3, 1, 0, 0],   // A: identico (flex resta sul className)
      ['rounded-control text-destructive text-title', 1, 3, 0, 1, 0],    // D: quasi, gli manca solo min-w-0
      ['rounded-control text-caption', 1, 2, 0, 0, 1],                   // C: stesse classi, ma rende un p
      ['text-caption text-destructive', 1, 2, 0, 0, 1]                   // B: manca rounded-control
    ])
    expect(combinazioni[0]!.catalogo.identiche).toEqual([['Etichetta tono="rosso"', 1]])
    expect(combinazioni[1]!.catalogo.vicine).toEqual([['Etichetta taglia="grande" tono="rosso" (+min-w-0)', 1]])
    expect(combinazioni[1]!.esempio?.riga).toBe(4)
  })

  it('il catalogo vero: le classi che Text e Button producono, lette e valutate (mai indovinate)', () => {
    const catalogo = classiDelCatalogo(ROOT)
    const per = (nome: string) => catalogo.find((o) => o.nome === nome)!
    expect(per('Text').tag).toBe('p')
    expect(per('Text').prodotti.find((p) => p.etichetta === 'size="small" tone="muted"')!.classi).toEqual(['min-w-0', 'text-muted-foreground', 'text-small'])
    // M1 + BC15 + A1 (fase aspetto): 8 taglie (c'è inherit e label) × 8 toni (inclusi working e foreground) × 3 pesi × shrink sì/no × truncate sì/no; `as` non cambia le classi,
    // così ogni prodotto ha UN insieme di classi e i dieci tag con cui Text lo rende (il default è p)
    expect(per('Text').prodotti).toHaveLength(9 * 8 * 3 * 2 * 2)
    expect(per('Text').prodotti.every((p) => p.tags.length === 10)).toBe(true)
    expect(per('Text').prodotti.find((p) => p.etichetta === 'size="inherit" shrink={false}')!.classi).toEqual([])
    expect(per('Text').prodotti.find((p) => p.etichetta === 'size="inherit" tone="muted" shrink={false}')!.props).toEqual({ size: 'inherit', tone: 'muted', shrink: false })
    expect(per('Tag').prodotti.find((p) => p.etichetta === '')!.classi).toEqual(['inline-flex', 'items-center', 'shrink-0', 'text-body', 'text-muted-foreground'])
    expect(per('Card').prodotti.map((p) => p.etichetta).sort()).toEqual(['', 'padding="none"', 'soft'])
    // Button compone con cva: un raggio e un respiro soli, l'icona senza respiro e col raggio dei controlli
    const button = per('Button')
    expect(button.stato).toBe('letto')
    expect(button.tag).toBe('button')
    expect(button.prodotti.find((p) => p.etichetta === '')!.classi).toEqual(expect.arrayContaining(['h-control', 'px-btn-inset', 'rounded-button', 'bg-primary', 'text-primary-foreground', 'font-medium', 'text-body']))
    expect(button.prodotti.find((p) => p.etichetta === 'icon')!.classi).toEqual(expect.arrayContaining(['w-control', 'rounded-control']))
    expect(button.prodotti.find((p) => p.etichetta === 'icon')!.classi).not.toContain('px-btn-inset')
    expect(button.prodotti.find((p) => p.etichetta === 'variant="secondary"')!.classi).toEqual(expect.arrayContaining(['border-input', 'hover:bg-accent']))
    // dove sta il bottone non cambia più le classi: nessun prodotto suo
    expect(button.prodotti.filter((p) => p.etichetta.includes('surface='))).toEqual([])
    // chi non si legge lo dice, col motivo
    for (const o of catalogo.filter((x) => x.stato === 'non letto' || x.stato === 'parziale')) expect(o.motivo, o.nome).toBeTruthy()
    expect(catalogo.filter((o) => o.prodotti.length).length).toBeGreaterThanOrEqual(53)
  })
})

describe('migrazione-catalogo M0: la CLI', () => {
  it('senza --scrivi non scrive niente e la somma per file coincide con tetto-ui.json', () => {
    const docs = [join(ROOT, 'docs/migrazione/mappa.md'), join(ROOT, 'docs/migrazione/mappa.json')].filter(existsSync)
    const impronta = () => docs.map((f) => createHash('sha256').update(readFileSync(f)).digest('hex'))
    const prima = impronta()
    const tetto = JSON.parse(readFileSync(join(ROOT, 'src/__tests__/guardie/tetto-ui.json'), 'utf8')) as { __totale: number }
    const esito = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: ROOT })
    expect(esito.status, esito.stderr).toBe(0)
    expect(esito.stderr).toBe('')
    expect(esito.stdout).toContain(`tetto ${tetto.__totale} = tetto-ui.json`)
    expect(esito.stdout).toContain('— coincidono')
    expect(esito.stdout).toContain('niente scritto')
    expect(impronta()).toEqual(prima)
  })
})

// Fase docs-inglese (DI1): la pagina è in inglese, come ogni documento del repo
// (docs/REGOLE.md; la guardia docs-inglese la legge come file). I dati di
// mappa.json restano in italiano (li leggono ruoli.mjs e i test): sono le
// PAROLE che finiscono nella pagina a cambiare lingua. Una mappa piccola a
// mano, con tutti i casi delle etichette: gli oggetti identici che non entrano
// tutti, il vicino, il tag nudo, i motivi del lettore del catalogo.
const MAPPA = {
  generata: { data: '2026-12-10T15:32:43.504Z', commit: '012345678' },
  totale: 10,
  cifre: { classiVisive: 8, classiStatiche: 6, classiDinamiche: 2, tagAMano: 2, inCommento: 0, elementi: 4, combinazioni: 3, copertura: { 10: 8, 20: 8, 40: 8 }, nonContate: 0, nonViste: 3 },
  aree: [{ nome: 'chat e card', tetto: 10, statiche: 6, dinamiche: 2, tagAMano: 2, voci: 4, file: 2, files: [{ file: 'A.tsx', tetto: 6 }, { file: 'B.tsx', tetto: 4 }] }],
  combinazioni: [
    { chiave: 'bg-card p-2', numero: 3, peso: 6, file: ['A.tsx', 'B.tsx'], tag: { button: 2, div: 1 }, esempio: 'A.tsx:3', esempioTag: 'button', catalogo: { coperte: 5, pesoCoperte: 6, identiche: [['Card', 3], ['Button', 1], ['Tag', 1]], vicine: [], quasi: 0, pesoQuasi: 0, mancano: 0 } },
    { chiave: 'text-title', numero: 1, peso: 1, file: ['B.tsx'], tag: { span: 1 }, esempio: 'B.tsx:7', esempioTag: '', catalogo: { coperte: 0, pesoCoperte: 0, identiche: [], vicine: [['Text size="title"', 1]], quasi: 1, pesoQuasi: 1, mancano: 0 } },
    { chiave: 'bg-card', numero: 1, peso: 1, file: ['B.tsx'], tag: { p: 1 }, esempio: 'B.tsx:9', esempioTag: 'p', catalogo: { coperte: 0, pesoCoperte: 0, identiche: [], vicine: [], quasi: 0, pesoQuasi: 0, mancano: 1 } }
  ],
  tagAMano: [
    { tag: 'input', chiave: '', visive: [], numero: 1, file: ['B.tsx'], esempio: 'B.tsx:12', catalogo: { coperte: 0, identiche: [], vicine: [] } },
    { tag: 'button', chiave: 'bg-card p-2', visive: ['bg-card', 'p-2'], numero: 1, file: ['B.tsx'], esempio: 'B.tsx:14', catalogo: { coperte: 0, identiche: [], vicine: [['Button', 1]] } }
  ],
  fuori: { perFile: [{ file: 'B.tsx', nonContate: 0, nonViste: 3, inCommento: 0 }] },
  catalogo: [
    { nome: 'Card', stato: 'letto', motivo: null, prodotti: [{}, {}] },
    { nome: 'Button', stato: 'letto', motivo: null, prodotti: [{}] },
    { nome: 'AppLogo', stato: 'non letto', motivo: 'restituisce 2 elementi, non uno', prodotti: [] },
    { nome: 'Icona', stato: 'non letto', motivo: 'troppe varianti (7)', prodotti: [] },
    { nome: 'Parziale', stato: 'parziale', motivo: '«STILE[x]» non ha un valore leggibile (in 3 prodotti letti su 9 combinazioni)', prodotti: [{}] },
    { nome: 'Sconosciuto', stato: 'non letto', motivo: 'un motivo che la pagina non conosce', prodotti: [] },
    { nome: 'Dialog', stato: 'senza classi', motivo: null, prodotti: [] }
  ]
}

describe('fase docs-inglese (DI1): la pagina di report() è in inglese', () => {
  const pagina = report(MAPPA)

  it('titolo, riga della generazione e cifre: le stesse, in inglese', () => {
    expect(pagina.startsWith('# The ceiling map (migrazione-catalogo phase, M0)\n\nGenerated by `scripts/migrazione/mappa.mjs --scrivi` on 2026-12-10 from HEAD `012345678`: it is not edited by hand, it is regenerated.')).toBe(true)
    expect(pagina).toContain('- **total 10** (= `tetto-ui.json`): 8 visual classes + 2 hand-written tags + 0 occurrences in a comment')
    expect(pagina).toContain('- visual classes: **static 6 (60.0%)** · **dynamic 2 (20.0%)**')
    expect(pagina).toContain('4 entries (elements with visual classes or with a hand-written tag) in 3 distinct combinations of visual classes')
    expect(pagina).toContain('**ceiling coverage**: first 10 combinations **80.0%** (8) · first 20 **80.0%** (8) · first 40 **80.0%** (8)')
    expect(pagina).toContain('There are 3 combinations: from the forty-first on, each set weighs at most 0 points; the first 40 are 5 entries out of 5.')
    expect(pagina).toContain('the entries with visual classes **identical** to a catalog object are 5 out of 5 (60.0% of the ceiling, 6 points); those that only lack the layout classes («close») are 1 (10.0%, 1 points); «missing» 1.')
  })

  it('le etichette delle tabelle e della colonna catalogo: identical, «missing», close, in all, il tag nudo', () => {
    expect(pagina).toContain('| area | ceiling | share | static classes | dynamic classes | hand-written tags | entries | files |')
    expect(pagina).toContain('| `chat e card` | 10 | 100.0% | 6 | 2 | 2 | 4 | 2 |')
    expect(pagina).toContain('| **total** | **10** | 100% | 6 | 2 | 2 | 4 | 2 |')
    expect(pagina).toContain('| # | visual classes | n | ceiling | files | tag | example | catalog |')
    expect(pagina).toContain('| 1 | `bg-card p-2` | 3 | 6 | 2 | <button> 2 · <div> 1 | A.tsx:3 · <button> | **Card** (3/3) · **Button** (1/3) · 5 in all |')
    expect(pagina).toContain('| 2 | `text-title` | 1 | 1 | 1 | <span> 1 | B.tsx:7 | «missing» — close: Text size="title" (1) |')
    expect(pagina).toContain('| 3 | `bg-card` | 1 | 1 | 1 | <p> 1 | B.tsx:9 · <p> | «missing» |')
    expect(pagina).toContain('| # | tag | visual classes | n | files | example | catalog |')
    expect(pagina).toContain('| 1 | `input` | — | 1 | 1 | B.tsx:12 · <input> | «missing» — the bare <input>: every object adds its own classes |')
    expect(pagina).toContain('| 2 | `button` | `bg-card p-2` | 1 | 1 | B.tsx:14 · <button> | «missing» — close: Button (1) |')
    expect(pagina).toContain('<input> **1** · <button> **1** — 2 in all, in 2 combinations of tags and classes.')
    expect(pagina).toContain("## Outside the guard's count")
    expect(pagina).toContain('0 visual classes stay outside the count there, and they must be zero. Outside className and cn up to 3 classes remain')
    expect(pagina).toContain('Files with something outside the count (classes not counted in className/cn · not seen · in a comment): B.tsx (0 · 3 · 0).')
  })

  it('le parole italiane di prima non ci sono più', () => {
    for (const italiano of ['La mappa del tetto', 'classi visive', 'tag scritti a mano', 'in tutto', '«manca»', '«quasi»', '(senza nome)', '## Le cifre', '## Per area', '## I tag a mano', '## Fuori dal conteggio', '## Come si legge', 'Non letti', 'Senza className', 'restituisce', 'non uno']) {
      expect(pagina, italiano).not.toContain(italiano)
    }
  })

  it('il catalogo letto, i non letti col motivo in inglese, quelli senza className', () => {
    expect(pagina).toContain('**The catalog read**: 3 objects, 4 products (object × variants): Card (2), Button (1), Parziale (1).')
    expect(pagina).toContain('**Not read** (4): AppLogo — returns 2 elements, not one; Icona — too many variants (7); Parziale — «STILE[x]» has no readable value (3 products read out of 9 combinations); Sconosciuto — un motivo che la pagina non conosce.')
    expect(pagina).toContain('Without a className on the element they render (1): Dialog.')
    // senza non letti la riga dice «none»
    expect(report({ ...MAPPA, catalogo: MAPPA.catalogo.slice(0, 2) })).toContain('**Not read** (0): none.')
  })

  it('i motivi del lettore del catalogo (frasi italiane in mappa.json): tutti quelli di catalogo.mjs arrivano in inglese, uno sconosciuto resta parola per parola', () => {
    const deiMotivi = (...motivi: string[]) => report({ ...MAPPA, catalogo: motivi.map((motivo) => ({ nome: 'X', stato: 'non letto', motivo, prodotti: [] })) })
    for (const [motivo, inglese] of [
      ['restituisce 2 elementi, non uno', 'X — returns 2 elements, not one'],
      ['troppe varianti (12)', 'X — too many variants (12)'],
      ['«STILE[x]» non ha un valore leggibile', 'X — «STILE[x]» has no readable value'],
      ['operatore non leggibile: LogicalExpression', 'X — unreadable operator: LogicalExpression'],
      ['proprietà non leggibile: MemberExpression', 'X — unreadable property: MemberExpression'],
      ['chiamata non leggibile: ArrowFunctionExpression', 'X — unreadable call: ArrowFunctionExpression'],
      ['espressione non leggibile: ConditionalExpression', 'X — unreadable expression: ConditionalExpression'],
      ['parametro non leggibile: RestElement', 'X — unreadable parameter: RestElement'],
      ['il corpo della funzione non è un solo `return`', 'X — the function body is not a single `return`'],
      ['le classi non sono una stringa', 'X — the classes are not a string'],
      ['le classi non sono una stringa (in 3 prodotti letti su 9 combinazioni)', 'X — the classes are not a string (3 products read out of 9 combinations)']
    ]) {
      expect(deiMotivi(motivo!), motivo).toContain(`**Not read** (1): ${inglese}.`)
    }
    expect(deiMotivi('un motivo nuovo, scritto da chi cambia catalogo.mjs')).toContain('**Not read** (1): X — un motivo nuovo, scritto da chi cambia catalogo.mjs.')
  })

  it('la pagina del repo è quella che report() scrive da mappa.json: identica, tranne al più la riga della generazione', () => {
    const generata = report(JSON.parse(readFileSync(join(ROOT, 'docs/migrazione/mappa.json'), 'utf8'))).split('\n')
    const salvata = readFileSync(join(ROOT, 'docs/migrazione/mappa.md'), 'utf8').split('\n')
    expect(generata).toHaveLength(salvata.length)
    const diverse = generata.flatMap((riga, i) => (riga === salvata[i] ? [] : [i + 1]))
    // la riga della generazione porta la data e il HEAD di quando si è rigenerata
    expect(diverse.filter((n) => !salvata[n - 1]!.startsWith('Generated by `scripts/migrazione/mappa.mjs --scrivi` on '))).toEqual([])
    expect(salvata.filter((riga) => riga.startsWith('Generated by `scripts/migrazione/mappa.mjs --scrivi` on '))).toHaveLength(1)
    for (const vecchio of ['La mappa del tetto', '## Le cifre', '## Per area', '## I tag a mano', '## Come si legge', '«manca»', 'in tutto']) expect(salvata.join('\n'), vecchio).not.toContain(vecchio)
  })
})
