// Fase skill · Sfoglia — RITOCCHI (T1–T5): la finestra Skill pulita dopo la
// verifica delle catture. Un solo campo di ricerca (quello in alto, che
// filtra insieme tue skill, plugin e pacchetti di Sfoglia), il contenuto
// della finestra è un @container (le righe SettingsRow mettono il controllo
// a destra), l'anteprima di Sfoglia mostra il displayName della griglia con
// lo slug nella riga piccola, un solo «Annulla» (in alto «‹ Indietro») e
// niente anello di focus all'apertura. Senza DOM (niente jsdom): si legge il
// sorgente, come le altre guardie del renderer; il comportamento VERO lo
// verifica la sonda scripts/fase-skill-sfoglia-probe.mjs sul DOM.
// (Fase design, DS4: in fondo anche il render dell'editor, per i campi e i bottoni ai token.)
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll, textOf } from './render-helper'

// C0 (fase linguaggio): SkillsWindow.tsx è smontato in components/plugin/ —
// skill-editor, plugin-detail e catalog-preview — e i pezzi si leggono lì
const PIECES = [
  '../components/plugin/skill-editor.tsx',
  '../components/plugin/plugin-detail.tsx',
  '../components/plugin/catalog-preview.tsx',
  '../components/plugin/skill-bits.ts'
].map((rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'))
const PANEL = fileURLToPath(new URL('../components/PluginPanel.tsx', import.meta.url))
const src = readFileSync(PANEL, 'utf8')
const pieces = PIECES.join('\n\n')

/** Il blocco di un componente interno dei PEZZI (dalla `function Nome` al successivo). */
function block(name: string): string {
  const start = pieces.indexOf(`function ${name}`)
  if (start < 0) throw new Error(`componente ${name} non trovato nei pezzi della skill (plugin/)`)
  const next = pieces.indexOf('\nfunction ', start + 10)
  return pieces.slice(start, next > 0 ? next : undefined)
}

describe('T1 → PL7: un solo campo di ricerca (quello della pagina Plugin)', () => {
  it('il campo dentro Sfoglia non c\'è mai stato nella pagina: resta solo quello in alto', () => {
    expect(src).not.toContain('skills-catalog-search')
    expect(src).not.toContain('catalogQuery')
    // il campo in alto della pagina resta UNO solo
    expect((src.match(/testId="plugin-search"/g) ?? []).length).toBe(1)
  })

  it('il campo in alto filtra ANCHE il catalogo di Sfoglia (la ricerca condivisa del catalogo)', () => {
    expect(src).toContain('searchSkillCatalog(catalog ?? [], query, lang)')
  })

  it('ricerca senza risultati → «Nessuna skill trovata» (il messaggio breve della pagina); l\'invito lungo solo a elenco VUOTO', () => {
    expect(src).toContain('<Trans>Nessuna skill. Creane una, importala, o chiedi a un bot di salvarne una.</Trans>')
    expect(src).toContain('<Trans>Nessuna skill trovata</Trans>')
  })
})

describe('T2 → PL7: il contenitore @container è quello dei fogli della pagina', () => {
  it('i fogli della pagina (editor, dettaglio plugin-skill, anteprima) sono @container', () => {
    // il pannello della pagina e i suoi fogli portano @container (le righe
    // SettingsRow dell'editor mettono il controllo a destra)
    const withContainer = src.match(/className="@container[^"]*"/g) ?? []
    expect(withContainer.length).toBeGreaterThanOrEqual(2)
  })
  it('la vecchia FINESTRA non c\'è più: in SkillsWindow.tsx restano solo i pezzi', () => {
    expect(pieces).not.toMatch(/export function SkillsWindow/)
    expect(pieces).not.toContain('Dialog open')
    expect(pieces).not.toContain('data-testid="skills-window"')
  })

  it('il componente condiviso SettingsRow non è stato toccato (la soglia resta nei suoi @[420px])', () => {
    // T2 si risolve nella finestra, non nel componente: la riga continua a
    // decidere dal contesto — qui si legge il sorgente condiviso
    const row = readFileSync(fileURLToPath(new URL('../components/settings/SettingsRow.tsx', import.meta.url)), 'utf8')
    expect(row).toContain('@[420px]:flex-row')
  })
})

describe('T3: il nome dell\'anteprima è lo stesso della riga del catalogo', () => {
  it('il titolo dell\'anteprima è l\'id umanizzato della voce (come la riga), con fonte e commit sotto', () => {
    const cp = block('CatalogPreview')
    expect(src).toMatch(/<CatalogPreview[^>]*entry=/)
    expect(cp).toContain('data-testid="skills-catalog-preview-title"')
    expect(cp).toMatch(/humanizeSkillName\(entry\.id\)/)
    // la riga piccola: owner/repo · commit (i primi 12)
    expect(cp).toMatch(/entry\.source\.repo[\s\S]{0,120}preview\.commit\.slice\(0, 12\)/)
  })
})

describe('T4: un solo «Annulla» in basso nell\'anteprima di una voce del catalogo', () => {
  it('in alto «‹ Indietro» che chiude; «Annulla» e «Aggiungi» restano in basso', () => {
    const cp = block('CatalogPreview')
    // il PRIMO bottone del blocco: l'Indietro, che chiude l'anteprima
    const atFirst = cp.indexOf('<button')
    const firstBtn = cp.slice(atFirst, cp.indexOf('</button>', atFirst))
    expect(firstBtn).toContain('<Trans>Indietro</Trans>')
    expect(firstBtn).toContain('data-testid="skills-catalog-back"')
    expect(firstBtn).toMatch(/onClick=\{onClose\}/)
    // UN solo «Annulla» nella riga delle azioni in basso, accanto ad «Aggiungi»
    // (nel diff dell'aggiornamento l'«Annulla» è un'altra cosa: chiude il diff)
    const atAdd = cp.indexOf('data-testid="skills-catalog-add"')
    expect(atAdd).toBeGreaterThan(0)
    const actions = cp.slice(cp.lastIndexOf('<div', atAdd), atAdd)
    expect((actions.match(/<Trans>Annulla<\/Trans>/g) ?? []).length).toBe(1)
    expect(cp).toContain('data-testid="skills-catalog-cancel"')
  })
})

describe('T5 → PL7: niente più dialogo della finestra Skill (niente anello di focus)', () => {
  it('la pagina Plugin non è un Dialog: nessun onOpenAutoFocus da compensare', () => {
    expect(src).not.toContain('onOpenAutoFocus')
    expect(pieces).not.toContain('onOpenAutoFocus')
  })
})

// ---- Fase design (DS4): i pezzi delle skill ai token ----
describe('T1–T5 → DS4 (fase design): i pezzi delle skill ai token', () => {
  /** Il codice dei pezzi, senza i commenti (che raccontano com'era). */
  const code = pieces.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

  it('niente più emoji né glifi al posto di un\'icona: davanti al nome di una skill di plugin e di una voce del catalogo c\'è un\'icona lucide, in una casa da 40 (il logo delle testate di scheda)', () => {
    expect(code).not.toMatch(/🧩|✦/)
    expect(code).toContain('<Puzzle className="size-5" />')
    expect(code).toContain('<Sparkles className="size-5" />')
    expect(code).toMatch(/const TILE = '[^']*size-10[^']*'/)
    // e il nome della skill, nel dettaglio di plugin e nell'anteprima, è il titolo del foglio (text-title)
    expect(code).toContain('text-title font-semibold">{humanizeSkillName(name)}')
    expect(code).toContain('text-title font-semibold" data-testid="skills-catalog-preview-title">{humanizeSkillName(entry.id)}')
    // niente più un 48 px col raggio suo: la misura è quella dei loghi
    expect(code).not.toContain('size-12')
  })

  it('i bottoni sono Button, e le azioni che ANNULLANO sono testo (ghost): mai un bottone pieno per «Annulla»', () => {
    const annulla = code.match(/<Button(?:(?!<\/Button>)[\s\S])*?<Trans>Annulla<\/Trans>\s*<\/Button>/g) ?? []
    // quattro: la pagina «Crea una skill» (mockup: «Annulla» · «Salva» in fondo), l'aggiornamento da GitHub, il fondo dell'anteprima, il diff dell'aggiornamento del catalogo
    expect(annulla).toHaveLength(4)
    for (const b of annulla) expect(b).toContain('variant="ghost"')
    // nessun <button> scritto a mano porta il testo di un'azione di salvataggio
    for (const hand of code.match(/<button\b[\s\S]*?<\/button>/g) ?? []) expect(hand).not.toMatch(/Salva|Aggiorna|Aggiungi|Rimuovi|Collega/)
  })

  it('l\'editor: la pagina «Crea una skill» coi campi e i bottoni del mockup (Input, Textarea, «Annulla» · «Salva»); il foglio che modifica una skill tiene i campi e «‹ Indietro»', async () => {
    const { SkillEditor } = await import('../components/plugin/skill-editor')
    const root = parseHtml(renderHtml(createElement(SkillEditor, { folder: null, onDone: () => undefined, onCancel: () => undefined })))
    const renderNew = (page: boolean) => parseHtml(renderHtml(createElement(SkillEditor, { folder: null, page, onDone: () => undefined, onCancel: () => undefined })))
    // la PAGINA «Crea una skill» (mockup): i campi sono i pezzi del catalogo (Input 38, Textarea), le etichette sopra, i segnaposto del mockup, in fondo «Annulla» (testo) e «Salva» (l'unico pieno); niente «‹ Indietro»: la freccia sta nella testata della pagina
    const pagina = renderNew(true)
    const name = findAll(pagina, (n) => n.attrs['data-testid'] === 'skill-field-name')[0]!
    for (const cls of ['h-field', 'rounded-field', 'text-body']) expect(name.attrs.class ?? '').toContain(cls)
    expect(name.attrs.placeholder).toBe('Es. Offerta per i clienti')
    const labels = findAll(pagina, (n) => n.tag === 'label').map((l) => textOf(l))
    expect(labels).toEqual(['Nome', 'Cosa fa e quando usarla'])
    const description = findAll(pagina, (n) => n.attrs['data-testid'] === 'skill-field-description')[0]!
    expect(description.tag).toBe('textarea')
    expect(description.attrs.placeholder).toBe('Es. Prepara un’offerta con i nostri prezzi quando un cliente la chiede.')
    const body = findAll(pagina, (n) => n.attrs['data-testid'] === 'skill-field-body')[0]!
    expect(body.tag).toBe('textarea')
    expect(body.attrs.placeholder).toBe('Scrivi i passaggi come li spiegheresti a un collega.')
    const bottoni = findAll(pagina, (n) => n.attrs['data-slot'] === 'button').map((b) => [b.attrs.class ?? '', textOf(b)] as const)
    expect(bottoni.map((b) => b[1]).slice(-2)).toEqual(['Annulla', 'Salva'])
    expect(bottoni.slice(-2)[0][0]).not.toContain('bg-primary')
    expect(bottoni.slice(-1)[0][0]).toContain('bg-primary')
    expect(findAll(pagina, (n) => n.attrs['data-testid'] === 'skill-back')).toHaveLength(0)
    // il FOGLIO che modifica una skill: i campi di prima (36, raggio dei controlli, testo di riga) e «‹ Indietro» in una casa alta 32
    const foglio = renderNew(false)
    const nameFoglio = findAll(foglio, (n) => n.attrs['data-testid'] === 'skill-field-name')[0]!
    for (const cls of ['h-field', 'rounded-field', 'text-body']) expect(nameFoglio.attrs.class ?? '').toContain(cls)
    const back = findAll(foglio, (n) => n.attrs['data-testid'] === 'skill-back')[0]!
    expect(back).toBeTruthy()
    const save = findAll(foglio, (n) => n.attrs['data-testid'] === 'skill-save')[0]!
    expect(save.attrs['data-slot']).toBe('button')
    expect(save.attrs.class).toContain('bg-primary')
  }, 20_000)
})
