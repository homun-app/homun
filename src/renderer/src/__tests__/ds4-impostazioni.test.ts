// Fase design (DS4, Impostazioni): le pagine delle Impostazioni passano al
// sistema — le stesse regole per tutte (DS1 in styles.css), i pezzi di DS2 al
// posto di ciò che ogni pagina scriveva a mano. Qui si prova ciò che il render
// statico decide: il GUSCIO del dialogo (riga ferma col titolo e la ✕, corpo
// che scorre largo quanto l'area e colonna centrata con PageColumn), i pezzi
// delle impostazioni (SettingsGroup, SettingsRow, SettingsSegments), la
// Cassaforte (UnderlineTabs, FlatRow, icone lucide al posto delle emoji),
// «Uso e costi» (DataTable) e le sezioni interne. Senza DOM: i componenti
// veri resi con react-dom/server, l'HTML letto come albero; dove serve
// «cliccare» si invoca il VERO handler delle props catturate (capture.els).
import './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, hasAncestor, dialogPassThroughMock, accessibleName, textOf, type HtmlNode } from './render-helper'
import { callsOf, fakeApiCalls, stubApiMethod } from './render-helper-install'
import { scan } from './design-scan'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())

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

const { Settings } = await import('../components/Settings')
const { VaultTab } = await import('../components/VaultSettings')
const { SettingsGroup } = await import('../components/settings/SettingsGroup')
const { SettingsRow } = await import('../components/settings/SettingsRow')
const { SettingsPage } = await import('../components/settings/SettingsPage')
const { SettingsAdvanced } = await import('../components/settings/SettingsAdvanced')
const { DiskSpaceSection, PruneFeedback } = await import('../components/settings/DiskSpaceSection')
const { EngineSection } = await import('../components/settings/EngineSection')
const { ApprovalsPage, RuleField } = await import('../components/settings/ApprovalsPage')
const { ModelsPage } = await import('../components/settings/ModelsPage')
const { AddProviderSheet, ProviderMark } = await import('../components/settings/AddProviderSheet')
const { useStore } = await import('../store')

/** Le classi di un nodo come insieme. */
const classes = (n: HtmlNode): string[] => (n.attrs['class'] ?? '').split(/\s+/).filter((c) => c !== '')
const has = (n: HtmlNode, ...cls: string[]): boolean => cls.every((c) => classes(n).includes(c))
const htmlOf = (element: ReactElement): HtmlNode => parseHtml(renderHtml(element))
const byTag = (root: HtmlNode, tag: string): HtmlNode[] => findAll(root, (n) => n.tag === tag)
const byText = (root: HtmlNode, text: string): HtmlNode | null => findAll(root, (n) => n.tag !== '#root' && textOf(n) === text)[0] ?? null

/** Le sei dimensioni di DS1: l'unico `text-<taglia>` che può comparire. */
const TEXT_SIZES = ['text-caption', 'text-small', 'text-body', 'text-reading', 'text-title', 'text-page']
/** Una taglia di Tailwind o una dimensione libera, al posto delle sei di DS1 (le stringhe vietate si scrivono qui apposta: è un test). */
const OFF_SYSTEM_SIZE = /^(?:[\w-]+:)*!?text-(?:(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl)(?:\/\S+)?|\[[^\]]*\])$/
/** Le classi `text-<taglia>` fuori dal sistema, in tutto l'albero. */
const textOffSystem = (root: HtmlNode): string[] =>
  findAll(root, () => true).flatMap((n) => classes(n).filter((c) => OFF_SYSTEM_SIZE.test(c)))
/**
 * Ciò che portano dentro Input e Select (components/ui), che non sono ancora migrati (non sono di questa
 * pagina): `md:text-sm` è la STESSA misura di text-body (14 px), e `file:text-sm` riguarda il bottone dei
 * campi file, che qui non ci sono. Le classi del campo passano da cn dentro il pezzo: alla pagina basta
 * passare le misure di DS1 (FIELD_ROW_CLS), e quando il pezzo sarà migrato queste spariscono da sole.
 */
const DEI_PEZZI_NON_MIGRATI = new Set(['md:text-sm', 'file:text-sm'])

/** Le classi `rounded-…` fuori dai tre raggi di DS1. */
const RADIUS_OFF_SYSTEM = /^(?:[\w-]+:)*!?rounded(?:-(?:ss|se|ee|es|[trbl]{1,2}))?(?:-(?:none|xs|sm|md|lg|xl|2xl|3xl|4xl|\[[^\]]*\]))?$/
/** Il bottone di parole (Button link) non ha riquadro: `rounded-none` è ammesso su di lui, e su nient'altro. */
const bottoneDiParole = (n: HtmlNode): boolean => n.attrs['data-slot'] === 'button' && has(n, 'border-b', 'border-muted-foreground')
const radiusOffSystem = (root: HtmlNode): string[] =>
  findAll(root, () => true).flatMap((n) => classes(n).filter((c) => RADIUS_OFF_SYSTEM.test(c) && !(c === 'rounded-none' && bottoneDiParole(n))))
/** Le misure scritte a mano (h-, w-, p-, gap- con le parentesi quadre) e le interlinee: fuori dal sistema. */
const MEASURE_OFF_SYSTEM = /^(?:[\w-]+:)*!?(?:h|w|max-w|min-h|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap)-\[[^\]]*\]$|^(?:[\w-]+:)*!?leading-/
const measureOffSystem = (root: HtmlNode): string[] =>
  findAll(root, () => true).flatMap((n) => classes(n).filter((c) => MEASURE_OFF_SYSTEM.test(c)))
/** Ogni icona lucide (svg) con una misura fuori dal catalogo (16, 18 di `size-icon`, 20) — o senza misura scritta qui. */
const iconsOffSize = (root: HtmlNode): string[] =>
  byTag(root, 'svg')
    .filter((n) => (n.attrs.class ?? '').includes('lucide-'))
    .map((n) => `${n.attrs.class}: ${classes(n).filter((c) => /^(?:size-|-?[wh]-)/.test(c)).join(' ') || '(senza misura)'}`)
    .filter((c) => !/(?:^| )size-(?:4|5|icon)(?: |$)/.test(c))
/** Le classi di tutto ciò che c'è in un albero. */
const everyClass = (root: HtmlNode): string[] => findAll(root, () => true).flatMap(classes)

/** Le classi di un albero senza ciò che portano dentro Input e Select (non ancora migrati: DEI_PEZZI_NON_MIGRATI). */
const classiSenzaPezzi = (root: HtmlNode): string[] => everyClass(root).filter((c) => !DEI_PEZZI_NON_MIGRATI.has(c))

/** Il contenitore che scorre del dialogo: quello dei contenuti, a destra della navigazione. */
const settingsScroller = (root: HtmlNode): HtmlNode =>
  findAll(root, (n) => has(n, 'overflow-y-auto', 'scroll-thin') && n.tag !== 'nav' && !hasAncestor(n, (a) => a.tag === 'nav'))[0]!
/** La riga di un dialogo per testid. */
const byTestId = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)

/** Render del dialogo su una scheda (come lo apre il bottoncino del menu: la scheda è il valore iniziale). */
function renderTab(tab: string): HtmlNode {
  capture.els.length = 0
  setStoreStateForRender(useStore, { settingsOpen: true, settingsTab: tab })
  return htmlOf(createElement(Settings))
}

describe('DS4 Impostazioni: i pezzi — SettingsGroup, SettingsRow, SettingsPage, SettingsAdvanced', () => {
  it('SettingsGroup: a quiet title, flush rows with a hairline between them, the sentence at the foot', () => {
    const root = htmlOf(createElement(SettingsGroup, { label: 'Aspetto', footer: 'una frase', children: createElement(SettingsRow, { title: 'Tema' }) }))
    const title = byTag(root, 'h3')[0]!
    expect(textOf(title)).toBe('Aspetto')
    expect(has(title, 'text-label', 'text-muted-foreground')).toBe(true)
    expect(findAll(root, (n) => has(n, '[&>:not([role=button]):not(:last-child)]:border-b'))).toHaveLength(1)
    expect(has(byTag(root, 'p')[0]!, 'max-w-foot', 'text-small', 'text-muted-foreground')).toBe(true)
    expect(everyClass(root).filter((c) => c.startsWith('bg-') || c.startsWith('rounded-'))).toEqual([])
    expect(textOffSystem(root)).toEqual([])
  })

  it('SettingsRow: the name in the text of the page, the sentence small and grey, the control on the right when there is room', () => {
    const root = htmlOf(createElement(SettingsRow, { title: 'Tema', description: 'una descrizione', control: createElement('span', null, 'ctrl') }))
    const row = byTag(root, 'div')[0]!
    expect(has(row, 'py-row-pad', 'flex-col', '@[420px]:flex-row', '@[420px]:items-center')).toBe(true)
    expect(has(byText(root, 'Tema')!, 'block', 'text-chat')).toBe(true)
    expect(classes(byText(root, 'Tema')!)).not.toContain('font-medium')
    expect(has(byText(root, 'una descrizione')!, 'block', 'max-w-sentence', 'text-small', 'text-muted-foreground')).toBe(true)
    expect(textOffSystem(root)).toEqual([])
  })

  it('SettingsRow `stacked`: il nome va a capo e il controllo resta sotto (le righe del modulo di configurazione)', () => {
    const root = htmlOf(createElement(SettingsRow, { stacked: true, title: 'Variabili d\u2019ambiente', description: 'd', control: createElement('span', null, 'c') }))
    const row = byTag(root, 'div')[0]!
    expect(row.attrs.class).not.toContain('@[420px]:flex-row')
    expect(byText(root, 'Variabili d\u2019ambiente')!.attrs.class).not.toContain('truncate')
  })

  it('SettingsPage: soltanto il ritmo (gap-group) — niente titolo, niente pr-12, niente max-w-3xl scritto a mano', () => {
    const html = renderHtml(createElement(SettingsPage, { children: createElement('p', null, 'x') }))
    expect(html).toBe('<div class="flex flex-col gap-group"><p>x</p></div>')
  })

  it('SettingsAdvanced: il bottone text-small con l\u2019icona da 16, e la freccia che gira quando è aperto', () => {
    capture.els.length = 0
    const chiuso = htmlOf(createElement(SettingsAdvanced, { children: createElement('p', null, 'dentro') }))
    const bottone = byTag(chiuso, 'button')[0]!
    expect(bottone.attrs['aria-expanded']).toBe('false')
    expect(has(bottone, 'h-control-sm', 'shrink-0', 'self-start', 'gap-1', 'rounded-control', 'text-small', 'text-muted-foreground', 'outline-none')).toBe(true)
    expect(textOf(bottone)).toBe('Avanzate')
    expect(byText(chiuso, 'dentro')).toBe(null)
    // il VERO handler: apre
    ;(capture.els.find((e) => e.type === 'button' && e.props['aria-expanded'] === false)!.props.onClick as () => void)()
    const svg = byTag(chiuso, 'svg')[0]!
    expect(classes(svg)).toContain('size-4')
    const aperto = htmlOf(createElement(SettingsAdvanced, { defaultOpen: true, label: 'Regole per strumento', children: createElement('p', null, 'dentro') }))
    expect(byTag(aperto, 'button')[0]!.attrs['aria-expanded']).toBe('true')
    // l'etichetta si può cambiare («Regole per strumento»)
    expect(textOf(byTag(aperto, 'button')[0]!)).toBe('Regole per strumento')
    const contenuto = byTag(aperto, 'p')[0]!.parent!
    expect(has(contenuto, 'flex', 'flex-col', 'gap-block')).toBe(true)
    expect(has(contenuto.parent!, 'flex', 'flex-col', 'gap-section-head')).toBe(true)
    // a girare è l'involucro dell'icona; la misura resta scritta fissa sull'icona
    expect(has(byTag(aperto, 'svg')[0]!.parent!, 'rotate-180')).toBe(true)
  })
})

/** Le classi di tutto ciò che sta DENTRO il dialogo (la cornice del dialogo è di ui/dialog: non è di questa pagina). */
const classesInsideDialog = (root: HtmlNode): string[] => {
  const frame = findAll(root, (n) => n.attrs['data-mock'] === 'dialog-content')[0]
  if (!frame) return findAll(root, () => true).flatMap(classes)
  return findAll(frame, () => true).filter((n) => n !== frame).flatMap(classes)
}

const TABS = [
  ['generale', 'Generali'],
  ['dati', 'Dati e computer'],
  ['modelli', 'Modelli'],
  ['approvazioni', 'Approvazioni'],
  ['vault', 'Cassaforte'],
  ['routine', 'Routine'],
  ['uso', 'Uso e costi']
] as const

describe('Settings fill the window', () => {
  const nav = (root: HtmlNode): HtmlNode => byTag(root, 'nav')[0]!
  const column = (root: HtmlNode): HtmlNode => nav(root).parent!

  it('the left column: the way back, the search, the seven sections, and the one you are in', () => {
    for (const [tab, name] of TABS) {
      const root = renderTab(tab)
      expect(byTag(column(root), 'button').map((b) => textOf(b)).slice(0, 8), tab).toEqual(['Torna a Homun', ...TABS.map(([, n]) => n)])
      expect(findAll(nav(root), (n) => n.attrs['aria-current'] === 'page').map(textOf), tab).toEqual([name])
      expect(iconsOffSize(column(root)), tab).toEqual([])
    }
    expect(byTag(column(renderTab('generale')), 'input')[0]!.attrs['aria-label']).toBe('Cerca impostazioni')
  })

  it('«Torna a Homun» closes', () => {
    renderTab('generale')
    ;(capture.els.find((e) => e.type === 'button' && e.props['data-testid'] === 'settings-back')!.props.onClick as () => void)()
    expect(useStore.getState().settingsOpen).toBe(false)
  })

  it('the head: the title once and one ✕ that closes, both outside what scrolls', () => {
    for (const [tab, name] of TABS) {
      const root = renderTab(tab)
      const title = findAll(root, (n) => n.attrs.id === 'sandbot-settings-title')
      expect(title.map(textOf), tab).toEqual([name])
      expect(title[0]!.attrs.tabindex, tab).toBe('-1')
      const close = byTag(root, 'button').filter((b) => accessibleName(b) === 'Chiudi')
      expect(close, tab).toHaveLength(1)
      for (const n of [title[0]!, close[0]!]) {
        expect(hasAncestor(n, (a) => has(a, 'h-col-head')), tab).toBe(true)
        expect(hasAncestor(n, (a) => has(a, 'overflow-y-auto')), tab).toBe(false)
      }
    }
    renderTab('generale')
    ;(capture.els.find((e) => e.type === 'button' && e.props['aria-label'] === 'Chiudi')!.props.onClick as () => void)()
    expect(useStore.getState().settingsOpen).toBe(false)
  })

  it('only the page scrolls, up to the edge of the window, with the content in the settings width', () => {
    for (const [tab] of TABS) {
      const scroller = settingsScroller(renderTab(tab))
      expect(has(scroller, 'min-h-0', 'flex-1', 'overflow-y-auto', 'overflow-x-hidden', 'scroll-thin', '[scrollbar-gutter:stable_both-edges]'), tab).toBe(true)
      expect(has(scroller.parent!, '@container', 'min-w-0', 'flex-1', 'flex-col'), tab).toBe(true)
      expect(classes(scroller.parent!).filter((c) => /^(?:p|px|py|pr)-/.test(c)), tab).toEqual([])
      const content = scroller.children[0]!.children[0]!
      expect(content.attrs['data-page-content'], tab).toBe('true')
      expect(content.attrs.style, tab).toBe('max-width:var(--w-settings)')
    }
  })

  it('under 1000 px the left column hides behind a button', () => {
    const root = renderTab('generale')
    expect(has(column(root), 'max-[999px]:hidden')).toBe(true)
    const open = byTag(root, 'button').find((b) => accessibleName(b) === 'Apri il menu')!
    expect(has(open, 'min-[1000px]:hidden')).toBe(true)
    expect(open.attrs['aria-expanded']).toBe('false')
  })

  it('every bot has its settings in the left column', () => {
    setStoreStateForRender(useStore, { agents: [{ id: 'a_1', name: 'Conti', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }], activeId: 'a_1', mainAgentId: 'a_1', openGroupId: null } as never)
    const bot = byTag(nav(renderTab('generale')), 'button').at(-1)!
    expect([textOf(bot), accessibleName(bot)]).toEqual(['Conti', 'Impostazioni del bot · Conti'])
  })

  it('«Torna alla guida» sits in the head only while the guide waits for a model', () => {
    setStoreStateForRender(useStore, {
      settingsOpen: true, settingsTab: null,
      onboarding: { needed: true, state: { step: 'model', done: ['welcome'], skipped: [], startedAt: 1 }, sequence: ['welcome', 'model', 'approvals', 'ready'], modelReady: false, guideOpen: false }
    } as never)
    const back = byTestId(htmlOf(createElement(Settings)), 'settings-back-to-guide')
    expect(back.map(textOf)).toEqual(['Torna alla guida'])
    expect(hasAncestor(back[0]!, (a) => has(a, 'h-col-head'))).toBe(true)
    setStoreStateForRender(useStore, { onboarding: null })
    expect(byTestId(renderTab('generale'), 'settings-back-to-guide')).toHaveLength(0)
  })
})

describe('DS4 Impostazioni: Generali', () => {
  const renderGenerale = (): HtmlNode => {
    setStoreStateForRender(useStore, {
      settingsOpen: true, settingsTab: null,
      updaterStatus: { current: '0.3.1001', canUpdate: true, needsMove: false, channel: 'stable' },
      onboarding: { needed: true, state: { step: 'ready', done: ['welcome', 'model'], skipped: ['model'], startedAt: 1 }, sequence: ['welcome', 'model', 'approvals', 'ready'], modelReady: true, guideOpen: false }
    } as never)
    return htmlOf(createElement(Settings))
  }

  it('«Tema» è un segmento: il radiogroup «Tema» con tre voci, l\u2019attiva piena e la sola scelta', () => {
    const root = renderGenerale()
    const group = findAll(root, (n) => n.attrs.role === 'radiogroup' && n.attrs['aria-label'] === 'Tema')[0]
    expect(group, 'il segmento del tema').toBeTruthy()
    expect(findAll(group!, (n) => n.tag === 'button').map((b) => [textOf(b), b.attrs['aria-checked']])).toEqual([
      ['Sistema', 'true'], ['Chiaro', 'false'], ['Scuro', 'false']
    ])
  })

  it('i campi delle righe sono Input e Select alti 32 (accanto ai bottoni), in text-body; il testid della lingua resta', () => {
    const root = renderGenerale()
    // la ricerca in cima alla barra è SearchField: la casa è la sua etichetta, provata in ui-search-field
    const campi = [...byTag(root, 'input').filter((n) => n.attrs.type !== 'search'), ...byTag(root, 'select')]
    expect(campi.length).toBeGreaterThanOrEqual(3)
    for (const el of campi) {
      expect(has(el, 'h-control-sm', 'rounded-control', 'text-body'), `${el.tag} ${el.attrs['aria-label'] ?? el.attrs.placeholder ?? ''}`).toBe(true)
      expect(el.attrs['data-slot'], el.tag).toBe(el.tag === 'input' ? 'input' : 'select')
    }
    expect(byTestId(root, 'ui-language-select')).toHaveLength(1)
    expect(campi.map((c) => c.attrs.class).join(' ')).not.toMatch(/rounded-\[|h-9(?: |$)/)
  })

  it('le azioni delle righe sono Button da 32: «Controlla» e «Rifai da capo» secondarie; «Riprendi» resta nella riga della guida', () => {
    const root = renderGenerale()
    const dentro = (nome: string): HtmlNode => byTag(settingsScroller(root), 'button').filter((b) => textOf(b) === nome)[0]!
    const controlla = dentro('Controlla')
    expect(accessibleName(controlla)).toBe('Controlla aggiornamenti')
    expect(has(controlla, 'h-control-sm', 'rounded-button', 'border-input', 'text-foreground')).toBe(true)
    const rifai = dentro('Rifai da capo')
    expect(has(rifai, 'h-control-sm', 'rounded-button', 'border-input', 'text-foreground')).toBe(true)
    const riprendi = dentro('Riprendi')
    expect(has(riprendi, 'h-control-sm', 'rounded-button', 'border-input')).toBe(true)
    // la riga della versione porta LEI il testid (prima un div intorno: la riga era il primo figlio di quel div, e sopra non c'era il filetto)
    const versione = byTestId(root, 'settings-update-row')[0]!
    expect(has(versione, 'py-row-pad')).toBe(true)
    expect(has(versione.parent!, '[&>:not([role=button]):not(:last-child)]:border-b'), 'figlia diretta delle righe a filo').toBe(true)
    // i due della guida stanno nella riga con il testid di sempre
    const [rigaGuida] = byTestId(root, 'settings-guide-row')
    expect(rigaGuida!.children.map((c) => textOf(c))).toEqual(['Riprendi', 'Rifai da capo'])
    // OGNI controllo del contenuto è alto 32 (h-control-sm): niente più pillole scritte a mano
    // (l'interruttore e le voci del segmento no: la loro misura è nel catalogo)
    for (const b of findAll(settingsScroller(root), (n) => n.tag === 'button')) {
      if (b.attrs.role === 'switch' || b.attrs.role === 'radio') continue
      expect(has(b, 'h-control-sm'), `${textOf(b)} (${b.attrs['aria-label'] ?? ''})`).toBe(true)
    }
  })

  it('tutto alle sei dimensioni, tre raggi, nessuna misura o interlinea scritta a mano; le icone lucide da 16 o 20', () => {
    const root = renderGenerale()
    const classi = classesInsideDialog(root).filter((c) => !DEI_PEZZI_NON_MIGRATI.has(c))
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(classi.filter((c) => /(?:^|\s)uppercase$|tracking-/.test(c))).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
    // niente più lo spazio per la ✕ dentro il contenuto, né la colonna scritta a mano
    expect(classi).not.toContain('pr-12')
    expect(classi).not.toContain('max-w-3xl')
  })

  it('the choices of «Dati e computer» are saved, and a value typed in the past stays among them', () => {
    renderTab('dati')
    for (const [name, key, value] of [['Uno sguardo al rientro', 'minAwayHours', 24], ['Pausa delle routine', 'awayPauseDays', 14]] as const) {
      const select = capture.els.find((e) => e.type === 'select' && e.props['aria-label'] === name)!
      ;(select.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: String(value) } })
      expect(callsOf('settingsSet')).toContainEqual({ method: 'settingsSet', args: [key, value] })
    }
  })
})

describe('DS4 Impostazioni: Routine', () => {
  it('senza un bot disponibile il selettore rimane e non si analizza il transcript', () => {
    setStoreStateForRender(useStore, { agents: [], activeId: null, mainAgentId: null, openGroupId: null })
    const root = settingsScroller(renderTab('routine'))
    expect(byTestId(root, 'routine-owner')).toHaveLength(1)
    expect(textOf(root)).not.toContain('Suggerisci dal transcript')
  })

  it('con un bot selezionato mostra la creazione secondaria e il suggerimento ghost con Sparkles', () => {
    setStoreStateForRender(useStore, {
      agents: [{ id: 'a_1', name: 'Bot', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }],
      activeId: 'a_1', mainAgentId: 'a_1', openGroupId: null
    } as never)
    const root = renderTab('routine')
    const page = settingsScroller(root)
    const owner = byTestId(page, 'routine-owner')[0]!
    expect(byTag(owner, 'option').find(n => n.attrs.value === 'a_1')?.attrs).toHaveProperty('selected')
    const buttons = byTag(page, 'button')
    const create = buttons.find(b => textOf(b) === '+ Nuova routine')!
    expect(has(create, 'h-control', 'rounded-button', 'border-input', 'text-foreground')).toBe(true)
    const bottone = buttons.find(b => textOf(b) === 'Suggerisci dal transcript')
    expect(bottone).toBeTruthy()
    expect(has(bottone!, 'h-control', 'rounded-button', 'text-foreground', 'hover:bg-accent')).toBe(true)
    const svg = byTag(bottone!, 'svg')[0]!
    expect(has(svg, 'size-4')).toBe(true)
    expect(classes(svg).some((c) => c.includes('sparkles'))).toBe(true)
    const classi = classesInsideDialog(root).filter((c) => !DEI_PEZZI_NON_MIGRATI.has(c))
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })
})

describe('«Spazio su disco» e «Computer dei bot» in «Dati e computer»', () => {
  it('«Spazio su disco»: each row says the size and what removing means; without a size its button is off', () => {
    const root = htmlOf(createElement(DiskSpaceSection, {
      initial: {
        engine: 'apple', freeBytes: 5_000_000_000, marginBytes: 1,
        rows: [{ id: 'box-files', bytes: 640_000_000, destructive: true }, { id: 'model', bytes: 2_500_000_000, destructive: true }, { id: 'reclaimable', bytes: null, destructive: false }]
      } as never
    }))
    const row = (id: string): HtmlNode => byTestId(root, `disk-space-${id}`)[0]!
    expect(textOf(row('box-files'))).toBe('File dei bot640 MB. Una volta eliminati non si recuperano.Elimina')
    expect(has(byTag(row('box-files'), 'button')[0]!, 'text-destructive')).toBe(true)
    expect(textOf(row('model'))).toBe('Modello integrato2,5 GBRimuovi')
    expect(byTag(row('model'), 'button')[0]!.attrs.disabled).toBeUndefined()
    expect(textOf(byTag(row('reclaimable'), 'button')[0]!)).toBe('Libera spazio')
    expect(byTag(row('reclaimable'), 'button')[0]!.attrs.disabled).toBe('')
    expect(textOf(root)).toContain('Spazio libero sul Mac: 5 GB. Prima di scaricare ne restano sempre 5.')
    expect(textOffSystem(root)).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('«Spazio su disco» mentre lavora: spinner da 16 e «Libero spazio…»; senza dati la scheda resta vuota', () => {
    const root = htmlOf(createElement(DiskSpaceSection))
    const lavoro = htmlOf(createElement(PruneFeedback, { working: true, outcome: null }))
    expect(has(byTag(lavoro, 'svg')[0]!, 'size-4', 'animate-spin')).toBe(true)
    expect(has(byTestId(lavoro, 'disk-space-prune-working')[0]!, 'text-small', 'text-muted-foreground')).toBe(true)
    // senza dati la scheda c'è, vuota: nessuna riga (solo il testid della sezione) e nessun bottone
    const sezione = byTestId(root, 'disk-space-section')[0]!
    expect(findAll(root, (n) => n !== sezione && (n.attrs['data-testid'] ?? '').startsWith('disk-space-'))).toEqual([])
    expect(byTag(root, 'button')).toEqual([])
    // nessun footer finché non si conosce lo spazio libero
    expect(textOf(sezione)).toBe('Spazio su disco')
  })

  const engine = (initial: object): HtmlNode => htmlOf(createElement(EngineSection, { initial: { setting: 'auto', chosen: 'apple-container', appleState: 'ready', dockerRunning: false, testPrefixInvalid: false, ...initial } as never }))

  it('«Computer dei bot»: when the engine is missing the row says so and has one action', () => {
    const root = engine({ chosen: null, appleState: 'not-installed' })
    expect(textOf(byTestId(root, 'engine-status-text')[0]!)).toBe('StatoDa installare: serve macOS 26 o successivoInstalla')
    expect(byTestId(root, 'engine-install')).toHaveLength(1)
    expect(textOf(byTestId(root, 'engine-install-hint')[0]!)).toContain('Dettagli')
    expect(byTestId(root, 'engine-uninstall')).toHaveLength(0)
  })

  it('«Computer dei bot»: running, it says which engine and who chose it', () => {
    const line = (initial: object): string => textOf(byTestId(engine(initial), 'engine-status-text')[0]!)
    expect(line({})).toBe('StatoMotore scelto in automatico: Apple containerAcceso')
    expect(line({ setting: 'docker', chosen: 'docker', dockerRunning: true })).toBe('StatoDockerAcceso')
    expect(line({ setting: 'docker', chosen: 'docker', dockerRunning: false })).toBe('StatoDocker non risponde: aprilo e riprova')
    expect(line({ appleState: 'stopped' })).toBe('StatoSpentoAccendi')
  })

  it('«Computer dei bot»: two menus, and the place of the commands stays empty until it is known', () => {
    const root = engine({})
    const menu = (name: string): HtmlNode => findAll(root, (n) => n.tag === 'select' && n.attrs['aria-label'] === name)[0]!
    expect(menu('Dove girano i comandi').attrs.disabled).toBe('')
    expect(byTag(menu('Dove girano i comandi'), 'option').map(textOf)).toEqual(['', 'Sul computer del bot', 'Direttamente sul Mac'])
    expect(byTag(menu('Motore'), 'option').map(textOf)).toEqual(['Automatico', 'Apple container', 'Docker'])
    const remove = byTestId(root, 'engine-uninstall')[0]!
    expect(accessibleName(remove)).toBe('Disinstalla lo strumento di Apple')
    expect(has(remove, 'text-destructive')).toBe(true)
    expect(has(remove, 'bg-destructive'), 'quiet: it is not the confirmation').toBe(false)
    expect(textOffSystem(root)).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })
})

describe('DS4 Impostazioni: la Cassaforte', () => {
  const PLUGINS = {
    names: [{ id: 'srv-token', bearer: true, headers: [], env: [] }, { id: 'srv-h', bearer: false, headers: ['X-Api-Key'], env: [] }],
    servers: [{ id: 'srv-token', name: 'token' }, { id: 'srv-h', name: 'registro' }]
  }
  it('le schede sono UnderlineTabs: UNA riga (tablist, mai a capo) con le cinque schede, l\u2019attiva selezionata, il testid vault-tabs', () => {
    for (const [tab, attiva] of [['login', 'Login'], ['plugins', 'Dei plugin'], ['concessioni', 'Concessioni']] as const) {
      const root = htmlOf(createElement(VaultTab, { initial: { tab } }))
      const lista = byTestId(root, 'vault-tabs')[0]
      expect(lista, tab).toBeTruthy()
      expect(lista!.attrs.role, tab).toBe('tablist')
      expect(has(lista!, 'flex-nowrap', 'overflow-x-auto'), tab).toBe(true)
      expect(classes(lista!), tab).not.toContain('flex-wrap')
      expect(byTag(lista!, 'button').map((b) => [b.attrs.role, textOf(b), b.attrs['aria-selected']]), tab).toEqual([
        ['tab', 'Login', 'false'], ['tab', 'Segreti', 'false'], ['tab', 'Dei plugin', 'false'], ['tab', 'Contatti', 'false'], ['tab', 'Concessioni', 'false']
      ].map(([role, nome]) => [role, nome, nome === attiva ? 'true' : 'false']))
      // una sola scheda piena
      expect(byTag(lista!, 'button').filter((b) => has(b, 'border-input', 'text-foreground')), tab).toHaveLength(1)
    }
  })

  it('«Dei plugin»: le righe sono FlatRow in un FlatList (alte almeno 52, il logo nello slot da 32), coi testid di sempre; «Apri nella scheda ›» è un Button da 32 che apre QUELLA scheda', () => {
    setStoreStateForRender(useStore, { settingsOpen: true, pluginOpen: false, pluginAt: null })
    capture.els.length = 0
    const root = htmlOf(createElement(VaultTab, { initial: { tab: 'plugins', plugins: PLUGINS } as never }))
    const pannello = byTestId(root, 'vault-plugins')[0]!
    const lista = pannello.children.find((c) => has(c, 'divide-y'))!
    expect(lista, 'l\u2019elenco a filo').toBeTruthy()
    expect(has(lista, 'divide-y', 'divide-border')).toBe(true)
    const riga = byTestId(root, 'vault-plugin-row-srv-token')[0]!
    expect(riga.parent).toBe(lista)
    // a filo: la riga non è un riquadro (niente fondo, niente raggio, niente bordo) — solo il filetto dell'elenco
    expect(classes(riga).filter((c) => /^(?:bg-|rounded-|border)/.test(c)), 'a filo: niente riquadri intorno alle righe').toEqual([])
    // sola lettura: la riga NON si apre
    expect(riga.attrs.role).toBeUndefined()
    expect(riga.attrs.tabindex).toBeUndefined()
    expect(has(riga, 'flex', 'min-h-row', 'py-row-pad', 'gap-row-gap')).toBe(true)
    expect(textOf(byTestId(riga, 'vault-plugin-name-srv-token')[0]!)).toBe('token')
    expect(textOf(byTestId(riga, 'vault-plugin-type-srv-token')[0]!)).toBe('token')
    // il logo di ripiego (nessun file per questo nome): l\u2019iniziale in una piastrella da 32
    expect(has(byTag(riga, 'span')[0]!, 'min-w-6', 'shrink-0', 'place-items-center')).toBe(true)
    const apri = byTestId(root, 'vault-plugin-open-srv-token')[0]!
    expect(riga.children.map((c) => c.tag).includes('span')).toBe(true)
    expect(hasAncestor(apri, (a) => a === riga)).toBe(true)
    expect(textOf(apri)).toBe('Apri nella scheda ›')
    expect(has(apri, 'h-control-sm', 'text-body', 'focus-visible:outline-ring')).toBe(true)
    expect(byTestId(root, 'vault-plugin-open-srv-h')).toHaveLength(1)
    // il VERO handler: chiude le Impostazioni e apre la pagina Plugin su quel server, «Account e bot»
    const choisie = capture.els.find((e) => e.type === 'button' && e.props['data-testid'] === 'vault-plugin-open-srv-h')
    expect(choisie, 'il bottone della seconda riga').toBeTruthy()
    ;(choisie!.props.onClick as () => void)()
    const s = useStore.getState() as unknown as { settingsOpen: boolean; pluginOpen: boolean; pluginAt: unknown }
    expect(s.settingsOpen).toBe(false)
    expect(s.pluginAt).toEqual({ kind: 'server', serverId: 'srv-h', tab: 'accounts' })
    expect(textOffSystem(root)).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(measureOffSystem(root)).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('i segreti: la riga è FlatRow con l\u2019icona lucide KeyRound da 16 al posto dell\u2019emoji; «elimina» è un\u2019azione quieta rossa; i campi sono Input da 36', () => {
    const root = htmlOf(createElement(VaultTab, {
      initial: { tab: 'segreti', secrets: [{ kind: 'secret', key: 'API_KEY', label: 'API_KEY', createdAt: 1 }] } as never
    }))
    const svg = byTag(root, 'svg').find((n) => classes(n).some((c) => c.includes('key-round')))
    expect(svg, 'l\u2019icona del segreto').toBeTruthy()
    expect(has(svg!, 'size-4')).toBe(true)
    expect(svg!.parent!.parent!.attrs['data-testid'] ?? '').toBe('')
    expect(textOf(root)).toContain('API_KEY')
    expect(has(svg!.parent!.parent!, 'min-h-row', 'py-row-pad')).toBe(true)
    const elimina = byTag(root, 'button').filter((b) => textOf(b) === 'elimina')[0]!
    // com'era: grigia a riposo, rossa solo al passaggio — e mai un fondo rosso (non è una conferma)
    expect(has(elimina, 'h-control-sm', 'rounded-button', 'border-transparent', 'text-foreground', 'hover:text-destructive')).toBe(true)
    expect(has(elimina, 'bg-destructive', 'text-destructive'), 'quieta: non è una conferma').toBe(false)
    for (const campo of byTag(root, 'input')) expect(has(campo, 'h-control', 'rounded-control', 'text-body'), campo.attrs.placeholder ?? '').toBe(true)
    const salva = byTag(root, 'button').filter((b) => textOf(b) === 'Salva')[0]!
    expect(has(salva, 'h-control', 'rounded-button', 'bg-primary')).toBe(true)
    expect(iconsOffSize(root)).toEqual([])
  })

  it('le azioni della scheda (Aggiungi, Annulla, Salva) sono Button; i segni + restano nel testo, dove li cercano le sonde', () => {
    const root = htmlOf(createElement(VaultTab))
    const aggiungi = byTag(root, 'button').filter((b) => textOf(b) === '+ Aggiungi login')[0]!
    expect(has(aggiungi, 'h-control', 'rounded-button', 'border-input', 'w-full')).toBe(true)
    expect(byTag(aggiungi, 'svg')).toEqual([])
    const contatti = htmlOf(createElement(VaultTab, { initial: { tab: 'contatti' } }))
    expect(byTag(contatti, 'button').map((b) => textOf(b))).toContain('+ Aggiungi contatto')
    expect(textOffSystem(root)).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(measureOffSystem(root)).toEqual([])
  })

  it('nel sorgente della Cassaforte non c\u2019è più nessuna emoji (le icone sono lucide) — e nessuna regola di DS6 è rotta', () => {
    expect(scan().filter((v) => v.file === 'components/VaultSettings.tsx')).toEqual([])
  })
})

describe('DS4 Impostazioni: Approvazioni', () => {
  const renderApprovals = (initial?: { mode?: unknown; cfg?: unknown; error?: 'save' | 'load'; saving?: boolean; grants?: unknown; allRules?: boolean; addingRule?: unknown; ruleFailed?: boolean }): HtmlNode => {
    capture.els.length = 0
    setStoreStateForRender(useStore, {
      settingsOpen: true,
      permissions: { default: 'needs_approval', rules: [{ tool: 'run-command', pattern: '*', mode: 'needs_approval' }, { tool: 'run-command', pattern: 'ls', mode: 'always_allow' }, { tool: 'mcp__*', pattern: '*', mode: 'needs_approval' }] }
    } as never)
    return htmlOf(createElement(ApprovalsPage, { initial } as never))
  }

  it('senza dati la pagina dice «caricamento…» (come prima)', () => {
    const root = renderApprovals()
    expect(textOf(root)).toBe('caricamento…')
    expect(has(byTag(root, 'p')[0]!, 'text-small', 'text-muted-foreground')).toBe(true)
  })

  /** the name of a choice card, without its sentence */
  const cardName = (card: HtmlNode): string => textOf(byTag(card, 'span')[0]!)

  it('un salvataggio o una lettura che falliscono si dicono, e senza lettura nessun modo risulta scelto', () => {
    const scelti = (root: HtmlNode): string[] => findAll(root, (n) => n.attrs.role === 'radio' && n.attrs['aria-checked'] === 'true').map(cardName)
    const avvisi = (root: HtmlNode): string[] => findAll(root, (n) => n.attrs.role === 'alert').map(textOf)
    const cfg = { enabled: true, providerId: 'p', model: 'm', allowRules: [], blockRules: [] }
    const salva = renderApprovals({ mode: 'auto', cfg, error: 'save', grants: [] })
    expect([scelti(salva), avvisi(salva)]).toEqual([['Approva per me'], ['Scelta non salvata. Riprova.']])
    const legge = renderApprovals({ error: 'load', grants: [] })
    expect([scelti(legge), avvisi(legge)]).toEqual([[], ['Non riesco a leggere la scelta attuale. Riapri le Impostazioni.']])
    expect(avvisi(renderApprovals({ mode: 'auto', cfg, grants: [] }))).toEqual([])
  })

  /** Impostazioni finte in memoria; con `trattieni` le scritture aspettano `libera`. */
  const memoria = (dati: Record<string, unknown>, trattieni = false) => {
    let libera: () => void = () => undefined
    const attesa = trattieni ? new Promise<void>((r) => { libera = r }) : null
    fakeApiCalls.length = 0
    stubApiMethod('settingsGet', (k, d) => dati[k as string] ?? d)
    stubApiMethod('settingsSet', async (k, v) => { await attesa; dati[k as string] = v })
    return { dati, libera: () => libera() }
  }
  const CFG = { enabled: true, providerId: 'p', model: 'm', allowRules: [], blockRules: ['mai pagare'] }
  const premi = (nome: string): void => {
    const cards = findAll(pagina!, (n) => n.attrs.role === 'radio').map(cardName)
    ;(capture.els.filter((e) => e.type === 'button' && e.props.role === 'radio')[cards.indexOf(nome)]!.props.onClick as () => void)()
  }
  let pagina: HtmlNode | null = null

  it('ogni pulsante salva il SUO modo: conta l’ultima scrittura, perché «chiedi» si scrive sempre per primo', async () => {
    for (const [nome, da, a] of [['Chiede prima', 'auto', 'ask'], ['Approva per me', 'ask', 'auto']] as const) {
      const { dati } = memoria({ 'approvals.mode': da, autoReview: { ...CFG, enabled: da === 'auto' } })
      pagina = renderApprovals({ mode: da, cfg: CFG, grants: [] })
      fakeApiCalls.length = 0
      premi(nome)
      // la pagina rilegge solo a salvataggio finito
      await vi.waitFor(() => expect(callsOf('settingsGet').map((c) => c.args[0])).toContain('approvals.mode'))
      expect(callsOf('settingsSet').filter((c) => c.args[0] === 'approvals.mode').at(-1)!.args[1], nome).toBe(a)
      expect(dati, nome).toMatchObject({ 'approvals.mode': a, autoReview: { enabled: a === 'auto', blockRules: ['mai pagare'] } })
    }
  })

  it('una regola scritta durante un altro salvataggio non sparisce: non parte e non risulta salvata', async () => {
    const m = memoria({ 'approvals.mode': 'auto', autoReview: CFG }, true)
    renderApprovals({ mode: 'auto', cfg: CFG, grants: [] })
    const campi = capture.els.filter((e) => e.type === RuleField)
    expect(campi).toHaveLength(2)
    const salva = (i: number): Promise<boolean> => (campi[i]!.props.onSave as (r: string[]) => Promise<boolean>)(['una'])
    const prima = salva(0)
    expect(await salva(1)).toBe(false)
    expect(callsOf('settingsSet')).toHaveLength(1)
    m.libera()
    expect(await prima).toBe(true)
    // finito il primo, il secondo passa
    expect(await salva(1)).toBe(true)
  })

  it('durante il salvataggio: le scelte spente, i campi si leggono e basta', () => {
    const stato = (saving: boolean) => {
      const root = renderApprovals({ mode: 'auto', cfg: CFG, saving, grants: [] })
      return {
        modi: findAll(root, (n) => n.attrs.role === 'radio').map((n) => 'disabled' in n.attrs),
        campi: byTag(root, 'textarea').map((n) => 'readOnly' in n.attrs)
      }
    }
    expect(stato(true)).toEqual({ modi: [true, true, true], campi: [true, true] })
    expect(stato(false)).toEqual({ modi: [false, false, false], campi: [false, false] })
  })

  it('le regole a parole: una per riga; «Salva» solo se cambiano, e la bozza resta se il salvataggio non riesce', async () => {
    const prova = async (draft: string | null, esito = true, saving = false) => {
      capture.els.length = 0
      const onSave = vi.fn(async () => esito), setDraft = vi.fn()
      const root = htmlOf(createElement(RuleField, { label: 'x', placeholder: 'y', help: 'z', rules: ['mai pagare', 'mai\ncancellare'], saving, draft, setDraft, onSave }))
      const nomi = byTag(root, 'button').map(textOf)
      if (nomi.length) await (capture.els.find((e) => e.type === 'button' && 'onClick' in e.props)!.props.onClick as () => unknown)()
      await Promise.resolve(); await Promise.resolve()
      return { testo: textOf(byTag(root, 'textarea')[0]!).replace(/\s+/g, ' '), nomi, salvate: onSave.mock.calls, bozza: setDraft.mock.calls }
    }
    expect(await prova(null)).toEqual({ testo: 'mai pagare mai cancellare', nomi: [], salvate: [], bozza: [] })
    const nuova = 'mai pagare\n\n  mai scrivere  '
    expect(await prova(nuova)).toMatchObject({ nomi: ['Salva', 'Annulla'], salvate: [[['mai pagare', 'mai scrivere']]], bozza: [[null]] })
    expect(await prova(nuova, false)).toMatchObject({ salvate: [[['mai pagare', 'mai scrivere']]], bozza: [] })
    expect(await prova(nuova, true, true)).toMatchObject({ salvate: [], bozza: [] })
  })

  it('«Quanto fanno da soli»: tre schede in un solo radiogroup, ognuna con la sua frase; i due campi solo in «Approva per me»', () => {
    const root = renderApprovals({ mode: 'auto', cfg: { enabled: true, providerId: 'p', model: 'm', allowRules: ['ls e cat'], blockRules: [] }, grants: [] })
    const gruppi = findAll(root, (n) => n.attrs.role === 'radiogroup')
    // un solo radiogroup in pagina: le sonde cercano «[role="radiogroup"] button», tre
    expect(gruppi).toHaveLength(1)
    expect(gruppi[0]!.attrs['aria-label']).toBe('Quanto fanno da soli')
    const voci = byTag(gruppi[0]!, 'button')
    expect(voci.map((v) => [cardName(v), v.attrs['aria-checked']])).toEqual([['Chiede prima', 'false'], ['Approva per me', 'true'], ['Accesso completo', 'false']])
    for (const v of voci) expect(has(v, 'rounded-choice', 'px-4', 'py-choice-pad'), textOf(v)).toBe(true)
    expect(has(voci[1]!, 'border-primary', 'inset-ring-1')).toBe(true)
    expect(textOf(root)).toContain('Cambia in Modelli')
    expect(byTag(root, 'label').map(textOf)).toEqual(['Continua da solo quando…', 'Fermati e chiedimi sempre quando…'])
    expect(textOf(byTag(root, 'textarea')[0]!)).toBe('ls e cat')
    expect(byTag(renderApprovals({ mode: 'ask', cfg: CFG, grants: [] }), 'textarea')).toEqual([])
    const classi = classiSenzaPezzi(root)
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('«Consensi salvati»: ogni riga dice chi, da quando o fino a quando e su che cosa, e si revoca', () => {
    const y = new Date().getFullYear()
    const root = renderApprovals({
      mode: 'ask', cfg: CFG,
      grants: [
        { id: 1, tool: 'run-command', target: 'ls', createdAt: new Date(2020, 11, 20).getTime(), agentId: null },
        { id: 2, tool: 'use-app', target: 'app:Posta', createdAt: new Date(y, 0, 5).getTime(), agentId: 'bot-a' },
        { id: 3, tool: 'use-app', target: 'url:rossi.example', createdAt: 1, expiresAt: new Date(y, 0, 5, 14, 30).getTime(), agentId: 'bot-a' }
      ]
    })
    // «Tutti i bot» per ultimo
    expect(byTestId(root, 'grants-row').map((r) => byTag(r, 'span').filter((x) => has(x, 'text-chat') || has(x, 'max-w-sentence')).map(textOf))).toEqual([
      ['Usare Posta', 'bot-a, dal 5 gennaio'],
      ['Aprire rossi.example', 'bot-a, scade alle 14:30'],
      ['Comandi', 'Tutti i bot, dal 20 dicembre 2020. ls']
    ])
    const revoca = byTag(root, 'button').filter((b) => textOf(b) === 'Revoca')
    expect(revoca).toHaveLength(3)
    for (const b of revoca) expect(has(b, 'h-control-sm', 'rounded-button', 'border-input')).toBe(true)
    // la frase sulle letture di un server c'è solo se serve
    expect(textOf(root)).not.toContain('sola lettura')
    expect(textOf(renderApprovals({ mode: 'ask', cfg: CFG, grants: [{ id: 4, tool: 'mcp__x__*', target: '*', scope: 'readOnly', createdAt: 1, agentId: null }] }))).toContain('sola lettura')
  })

  const nomi = (root: HtmlNode): string[] => byTag(root, 'select').map((x) => x.attrs['aria-label'] ?? x.attrs.id ?? '')
  it('«Regole per strumento»: in vista la regola di un comando e quella di tutti gli altri; il resto dietro un pulsante', () => {
    const root = renderApprovals({ mode: 'ask', cfg: CFG, grants: [] })
    expect(nomi(root)).toEqual(['Comando ls', 'Tutti gli altri strumenti'])
    expect(byTag(byTag(root, 'select')[0]!, 'option').map(textOf)).toEqual(['Consenti sempre', 'Chiedi approvazione', 'Blocca'])
    expect(byTag(root, 'button').map(textOf)).toEqual(expect.arrayContaining(['Togli', 'Aggiungi una regola', 'Mostra tutte le regole (3)']))
    const tutte = renderApprovals({ mode: 'ask', cfg: CFG, grants: [], allRules: true })
    expect(nomi(tutte)).toEqual(['Comandi', 'Comando ls', 'Strumenti delle app collegate', 'Tutti gli altri strumenti'])
    // si toglie solo la regola di un comando: le altre nascono con Homun
    expect(byTag(tutte, 'button').filter((b) => textOf(b) === 'Togli')).toHaveLength(1)
  })

  it('una regola nuova: solo gli strumenti che rispondono a una regola, e si salva senza toccare le altre', async () => {
    fakeApiCalls.length = 0
    const root = renderApprovals({ mode: 'ask', cfg: CFG, grants: [], addingRule: true })
    const modulo = byTestId(root, 'add-rule')[0]!
    expect(byTag(byTag(modulo, 'select')[0]!, 'option').map(textOf)).toEqual(['Comandi'])
    expect(byTag(modulo, 'input').map((x) => x.attrs.id)).toEqual(['rule-command'])
    // le regole in vigore non sono più quelle della pagina: «rm» è stato bloccato altrove
    const inVigore = { default: 'needs_approval', rules: [{ tool: 'run-command', pattern: '*', mode: 'needs_approval' }, { tool: 'run-command', pattern: 'rm', mode: 'blocked' }] }
    stubApiMethod('getPermissions', () => inVigore)
    const aggiungi = capture.els.find((e) => typeof e.props.onAdd === 'function')!.props.onAdd as (r: unknown) => Promise<void>
    await aggiungi({ tool: 'run-command', pattern: 'curl', mode: 'blocked' })
    // questa invece allenterebbe un blocco che la pagina non mostrava: non si scrive
    await aggiungi({ tool: 'run-command', pattern: 'rm', mode: 'always_allow' })
    const scritte = callsOf('setPermissions').map((c) => (c.args[0] as { rules: Array<{ pattern: string; mode: string }> }).rules.map((r) => r.pattern + ' ' + r.mode))
    expect(scritte).toEqual([['* needs_approval', 'rm blocked', 'curl blocked']])
  })

  it('una regola che lascia passare più di oggi lo dice prima del salvataggio; un salvataggio fallito si vede', () => {
    const modulo = (mode: string): string => textOf(byTestId(renderApprovals({ mode: 'ask', cfg: CFG, grants: [], addingRule: { tool: 'run-command', pattern: 'curl', mode } }), 'add-rule')[0]!)
    expect(modulo('always_allow')).toContain('Oggi chiede prima. Con questa regola non chiederà più.')
    expect(modulo('needs_approval')).not.toContain('Oggi')
    expect(modulo('blocked')).not.toContain('Oggi')
    const fallita = renderApprovals({ mode: 'ask', cfg: CFG, grants: [], ruleFailed: true })
    expect(findAll(fallita, (n) => n.attrs.role === 'alert').map(textOf)).toContain('Scelta non salvata. Riprova.')
  })
})

describe('DS4 Impostazioni: Modelli', () => {
  /** Il render della pagina Modelli con un provider APERTO (C0: ProviderDetail non è più esportata). */
  const renderModelliAperto = (id: string): HtmlNode => htmlOf(createElement(ModelsPage, { initial: { expanded: id } } as never))
  const PROVIDERS = [
    { id: 'ollama', name: 'Ollama (locale)', kind: 'ollama', baseUrl: 'http://127.0.0.1:41134', apiKey: '', enabled: true, hasKey: false },
    { id: 'custom_1', name: 'Finto locale', kind: 'custom', baseUrl: 'http://127.0.0.1:8000/v1', apiKey: '', enabled: false, hasKey: true }
  ]
  beforeEach(() => { setStoreStateForRender(useStore, { providers: PROVIDERS } as never) })

  it('ogni provider è una riga a filo che si apre (FlatRow): alta almeno 52, il logo nello slot da 32, nome e riga grigia, lo stato, la freccia', () => {
    const root = renderTab('modelli')
    const righe = findAll(settingsScroller(root), (n) => n.attrs.role === 'button')
    expect(righe).toHaveLength(2)
    for (const [i, riga] of righe.entries()) {
      expect(has(riga, 'min-h-row', 'py-row-pad', 'gap-row-gap', 'cursor-pointer'), String(i)).toBe(true)
      expect(riga.attrs.tabindex, String(i)).toBe('0')
      // l'anello del fuoco verso l'interno (la scheda ritaglia ai suoi angoli), e mai `focus:`
      // (fase linguaggio-ritocchi: mai nemmeno `outline-none` accanto — in Tailwind 4 azzera l'anello, misurato dalla sonda b20-bug)
      expect(has(riga, 'focus-visible:outline-2', 'focus-visible:-outline-offset-2', 'focus-visible:outline-ring'), String(i)).toBe(true)
      expect(has(riga, 'outline-none'), String(i)).toBe(false)
      expect(classes(riga).filter((c) => /(?:^|\s)focus:/.test(c)), String(i)).toEqual([])
      expect(has(byTag(riga, 'span')[0]!, 'min-w-6', 'shrink-0', 'place-items-center'), String(i)).toBe(true)
    }
    expect(textOf(righe[0])).toContain('Ollama (locale)')
    expect(textOf(righe[0])).toContain('Sul tuo Mac · … modelli · gratis e privato')
    // il nome intero si legge al passaggio (prima: title sul bottone)
    expect(byTag(righe[0], 'span').some((s) => s.attrs.title === 'Ollama (locale)')).toBe(true)
    // le azioni in fondo alla scheda: «Aggiungi provider», «Aggiungi riserva» e la riga che porta a «Uso e costi»
    // con la catena delle riserve letta compare «Aggiungi riserva» (fino al tetto K4): un bottone da 32 con l'icona da 16
    const conCatena = htmlOf(createElement(ModelsPage, { initial: { chain: [] } }))
    const riserva = byTag(conCatena, 'button').filter((b) => textOf(b) === 'Aggiungi riserva')[0]
    expect(riserva, '«Aggiungi riserva» con la catena letta').toBeTruthy()
    // l'anello verso l'interno senza `outline-none` (in Tailwind 4 la azzera: fase linguaggio-ritocchi)
    expect(has(riserva!, 'min-h-row', 'py-row-pad', 'text-body', 'text-muted-foreground', 'focus-visible:outline-2', 'focus-visible:-outline-offset-2', 'focus-visible:outline-ring')).toBe(true)
    expect(has(riserva!, 'outline-none')).toBe(false)
    expect(has(byTag(riserva!, 'svg')[0]!, 'size-4')).toBe(true)
    // con una riserva: il suo posto è un dettaglio grigio, e il menu «Altre azioni» è un'icona lucide (non più il segno «⋯»)
    const conRiserva = htmlOf(createElement(ModelsPage, { initial: { chain: [{ providerId: 'ollama', model: 'x' }] } }))
    expect(findAll(conRiserva, (n) => n.attrs['aria-label'] === 'Altre azioni')).toHaveLength(1)
    expect(textOf(conRiserva)).toContain('1.')
    expect(iconsOffSize(conRiserva)).toEqual([])
    expect(textOf(conRiserva)).not.toContain('⋯')
    const bottoni = byTag(settingsScroller(root), 'button').map(textOf)
    expect(bottoni).toContain('Aggiungi provider')
    expect(bottoni.some((t) => t.startsWith('Uso e costi'))).toBe(true)
    // senza la catena letta la riga dice «…» e «Aggiungi riserva» non c'è (come prima)
    expect(bottoni).not.toContain('Aggiungi riserva')
    // la scheda dei provider: tutto ai token (dentro c'\u00e8 solo ciò che è di questa pagina)
    const scheda = righe[0]!.parent!.parent!
    expect(hasAncestor(righe[0]!, (a) => has(a, '[&>:not([role=button]):not(:last-child)]:border-b'))).toBe(true)
    const classi = findAll(scheda, () => true).flatMap(classes)
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(classi.filter((c) => /(?:^|\s)uppercase$|tracking-/.test(c))).toEqual([])
    expect(iconsOffSize(scheda)).toEqual([])
  })

  it('il provider aperto sul posto: i campi sono Input da 36, «Salva» la pillola piena, «Scollega» quieta rossa, la chiusura un bottone tondo da 32', () => {
    // C0 (fase linguaggio): ProviderDetail non è più esportato — si apre da ModelsPage con initial.expanded
    const root = renderModelliAperto(PROVIDERS[1]!.id)
    for (const campo of byTag(root, 'input')) expect(has(campo, 'h-control', 'rounded-control', 'text-body'), campo.attrs.placeholder ?? '').toBe(true)
    expect(findAll(root, (n) => n.attrs.placeholder === 'Nome')).toHaveLength(1)
    const salva = byTag(root, 'button').filter((b) => textOf(b) === 'Salva')[0]!
    expect(has(salva, 'h-control', 'rounded-button', 'bg-primary')).toBe(true)
    const scollega = byTag(root, 'button').filter((b) => textOf(b) === 'Scollega')[0]!
    expect(has(scollega, 'h-control-sm', 'text-destructive')).toBe(true)
    expect(has(scollega, 'bg-destructive'), 'quieta: la conferma viene dopo').toBe(false)
    const chiudi = byTag(root, 'button').filter((b) => b.attrs['aria-label'] === 'Chiudi')[0]!
    expect(has(chiudi, 'h-control-sm', 'w-control-sm', 'rounded-control')).toBe(true)
    expect(has(byTag(chiudi, 'svg')[0]!, 'size-4')).toBe(true)
    const classi = classiSenzaPezzi(root)
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('ProviderMark: il logo da 40 nelle testate e da 32 nelle righe (DS1: prima 44 e 28), l\u2019icona Server 20 o 16', () => {
    const md = htmlOf(createElement(ProviderMark, { kind: 'custom', name: 'Il mio gateway' }))
    const sm = htmlOf(createElement(ProviderMark, { kind: 'custom', name: 'Il mio gateway', size: 'sm' }))
    expect(has(byTag(md, 'span')[0]!, 'size-10')).toBe(true)
    expect(has(byTag(sm, 'span')[0]!, 'size-8')).toBe(true)
    expect(has(byTag(md, 'svg')[0]!, 'size-5')).toBe(true)
    expect(has(byTag(sm, 'svg')[0]!, 'size-4')).toBe(true)
    expect(iconsOffSize(md)).toEqual([])
    expect(iconsOffSize(sm)).toEqual([])
    const lettera = htmlOf(createElement(ProviderMark, { kind: 'lmstudio', name: 'LM Studio' }))
    expect(textOf(byTag(lettera, 'span')[0]!)).toBe('L')
    expect(has(byTag(lettera, 'span')[0]!, 'font-semibold', 'text-title')).toBe(true)
    const letteraSm = htmlOf(createElement(ProviderMark, { kind: 'lmstudio', name: 'LM Studio', size: 'sm' }))
    expect(has(byTag(letteraSm, 'span')[0]!, 'text-reading')).toBe(true)
  })
})

describe('DS4 Impostazioni: il foglio «Aggiungi provider»', () => {
  beforeEach(() => { setStoreStateForRender(useStore, { providers: [], agents: [{ id: 'a_1', name: 'Bot', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }], mainAgentId: 'a_1' } as never) })

  it('passo 1: titolo text-title (non nel font dei titoli di pagina), ricerca in una pillola da 36, gruppi con l\u2019etichetta text-caption e righe a filo (logo da 32, «Collega» a destra)', () => {
    const root = htmlOf(createElement(AddProviderSheet, { onClose: () => undefined, onSaved: () => undefined }))
    const foglio = byTag(root, 'strong')[0]!.parent!.parent!
    expect(has(foglio, 'rounded-surface', 'bg-card')).toBe(true)
    expect(classes(foglio)).not.toContain('rounded-3xl')
    const titolo = byTag(root, 'strong')[0]!
    expect(has(titolo, 'text-title', 'font-semibold')).toBe(true)
    expect(classes(titolo)).not.toContain('font-display')
    expect(textOf(titolo)).toBe('Aggiungi provider')
    // C4: la ricerca è SearchField (l'unica dell'app): la casa da 36 col fondo tenue e il raggio dei controlli
    const cerca = byTag(root, 'input')[0]!
    expect(cerca.attrs.placeholder).toBe('Cerca (Ollama, Anthropic…)')
    expect(has(cerca.parent!, 'h-row-side', 'rounded-field', 'border-input', 'bg-popover')).toBe(true)
    // le etichette di gruppo: l\u2019intestazione di gruppo del sistema
    for (const nome of ['Sul tuo Mac', 'Con una chiave', 'Un altro server']) {
      const etichetta = byTag(root, 'h3').filter((n) => textOf(n) === nome)[0]
      expect(etichetta, nome).toBeTruthy()
      expect(has(etichetta!, 'text-caption', 'font-medium', 'text-muted-foreground'), nome).toBe(true)
    }
    // le righe: FlatRow che si aprono, col logo nello slot da 32 e «Collega» a destra
    const righe = findAll(root, (n) => n.attrs.role === 'button')
    expect(righe.length).toBeGreaterThanOrEqual(5)
    for (const riga of righe) {
      expect(has(riga, 'min-h-row', 'py-row-pad', 'gap-row-gap'), textOf(riga)).toBe(true)
      expect(has(byTag(riga, 'span')[0]!, 'min-w-6', 'shrink-0', 'place-items-center')).toBe(true)
      expect(textOf(riga)).toContain('Collega')
    }
    // il nome è il titolo della riga (le sonde leggono i bottoni per nome: qui è un nodo suo)
    const titoli = righe.map((r) => byTag(r, 'span').map(textOf))
    expect(titoli.some((t) => t.includes('Ollama'))).toBe(true)
    expect(titoli.some((t) => t.includes('Anthropic'))).toBe(true)
    // a filo: niente riquadri intorno alle righe
    expect(findAll(righe[0]!.parent!, () => true).filter((n) => n !== righe[0]).length).toBeGreaterThan(0)
    const classi = classiSenzaPezzi(root)
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('passo 2 (tipi con una chiave): i campi sono Input da 36 (l\u2019id della chiave resta), «Collega …» la pillola piena larga quanto il foglio, «Indietro» un bottone tondo da 32', () => {
    const root = htmlOf(createElement(AddProviderSheet, { initialKind: 'anthropic', onClose: () => undefined, onSaved: () => undefined }))
    const chiave = findAll(root, (n) => n.attrs.id === 'sandbot-addprovider-key')[0]!
    expect(has(chiave, 'h-control', 'rounded-control', 'text-body')).toBe(true)
    const indietro = byTag(root, 'button').filter((b) => b.attrs['aria-label'] === 'Indietro')[0]!
    expect(has(indietro, 'h-control-sm', 'w-control-sm', 'rounded-control')).toBe(true)
    expect(has(byTag(indietro, 'svg')[0]!, 'size-4')).toBe(true)
    const collega = byTag(root, 'button').filter((b) => textOf(b).startsWith('Collega Anthropic'))[0]!
    expect(has(collega, 'h-control', 'rounded-button', 'bg-primary', 'w-full')).toBe(true)
    expect(textOf(root)).toContain('La chiave resta nel Portachiavi del Mac.')
    const classi = classiSenzaPezzi(root)
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('passo 2 (sul tuo Mac): «Cerca di nuovo» la pillola piena; i risultati righe a filo con «Collegato»', () => {
    const root = htmlOf(createElement(AddProviderSheet, { initialKind: 'ollama', onClose: () => undefined, onSaved: () => undefined }))
    const cerca = byTag(root, 'button').filter((b) => textOf(b) === 'Cerca di nuovo')[0]!
    expect(has(cerca, 'h-control', 'rounded-button', 'bg-primary', 'w-full')).toBe(true)
    expect(textOf(root)).toContain('Cerco Ollama sul tuo Mac (porta 11434).')
  })
})

describe('DS4 Impostazioni: «Uso e costi»', () => {
  const ROWS = [
    { providerId: 'p1', providerKind: 'openai-compatible', model: 'finto', calls: 69, input: 2496, output: 336, cacheRead: 0, cacheWrite: 0, costUsd: 0.0123, costPartial: true, source: 'turn', agentId: 'a1', agentName: 'Bot' },
    { providerId: 'p2', providerKind: 'ollama', model: 'locale-x', calls: 3, input: 10, output: 5, cacheRead: 0, cacheWrite: 0, costUsd: null, costPartial: false, source: 'routine-suggest', agentId: null, agentName: null }
  ]

  it('nel dialogo: due segmenti (il periodo, la vista) e i quattro numeri — etichette text-caption, numeri a 20 px', () => {
    const root = renderTab('uso')
    const gruppi = findAll(root, (n) => n.attrs.role === 'radiogroup')
    expect(gruppi).toHaveLength(2)
    expect(byTag(gruppi[0]!, 'button').map(textOf)).toEqual(['Oggi', '7 giorni', '30 giorni', 'Questo mese'])
    expect(byTag(gruppi[0]!, 'button').map((b) => b.attrs['aria-checked'])).toEqual(['false', 'true', 'false', 'false'])
    expect(byTag(gruppi[1]!, 'button').map(textOf)).toEqual(['per modello', 'per bot', 'per origine'])
    const dentro = settingsScroller(root)
    // niente maiuscoletto: le etichette restano scritte come sono (minuscole comprese)
    expect(findAll(dentro, (n) => has(n, 'truncate', 'text-caption')).map(textOf)).toEqual(['chiamate', 'token in', 'token out', 'costo totale'])
    const numeri = findAll(dentro, (n) => has(n, 'text-title', 'tabular-nums'))
    expect(numeri.map(textOf)).toEqual(['0', '0', '0', '$0,000'])
    for (const n of numeri) expect(has(n, 'truncate')).toBe(true)
    expect(classes(numeri[3]!.parent!).some((c) => c === 'bg-foreground')).toBe(true)
    expect(textOf(dentro)).toContain('caricamento…')
    // DENTRO il contenuto: niente maiuscoletto, e il font dei titoli di pagina non compare (è solo del titolo, nella riga ferma)
    const classi = everyClass(dentro).filter((c) => !DEI_PEZZI_NON_MIGRATI.has(c))
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(classi.filter((c) => /(?:^|\s)uppercase$|tracking-|font-display/.test(c)), 'niente maiuscoletto, e il font dei titoli solo sul titolo').toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
  })

  it('la tabella è DataTable: intestazioni text-caption grigie in tono normale e su una riga, i numeri a destra, «parziale» il dettaglio grigio, «locale» una cella secondaria', () => {
    setStoreStateForRender(useStore, { providers: [] } as never)
    // C0 (fase linguaggio): UsageTab non è più esportata (serviva solo ai
    // test): si rende tramite Settings, con la cucitura usageInitial
    setStoreStateForRender(useStore, { settingsOpen: true, settingsTab: 'uso' })
    const root = htmlOf(createElement(Settings, { usageInitial: { rows: ROWS, modelRows: [], prices: {} } } as never))
    const table = byTag(root, 'table')[0]!
    // se non ci sta scorre DENTRO la tabella: mai la pagina
    expect(has(table.parent!, 'overflow-x-auto', 'scroll-thin')).toBe(true)
    expect(has(table, 'w-full', 'table-fixed', 'text-left')).toBe(true)
    const th = byTag(table, 'th')
    expect(th.map(textOf)).toEqual(['modello', 'chiamate', 'token in', 'token out', 'cache', 'costo'])
    for (const h of th) {
      expect(has(h, 'text-body', 'text-muted-foreground', 'font-normal', 'whitespace-nowrap'), textOf(h)).toBe(true)
      expect(classes(h), textOf(h)).not.toContain('uppercase')
    }
    expect(th.map((h) => classes(h).includes('text-right'))).toEqual([false, true, true, true, true, true])
    const righe = byTag(byTag(table, 'tbody')[0]!, 'tr')
    expect(righe).toHaveLength(2)
    for (const r of righe) expect(has(r, 'border-b', 'border-border')).toBe(true)
    const celle = byTag(righe[0]!, 'td')
    expect(celle.map((c) => classes(c).includes('text-right'))).toEqual([false, true, true, true, true, true])
    for (const c of celle) expect(has(c, 'py-item-pad')).toBe(true)
    expect(textOf(celle[0]!)).toBe('openai-compatible:finto')
    expect(has(byTag(celle[0]!, 'span')[1]!, 'font-mono')).toBe(true)
    // i numeri come li scrive la lingua dell'interfaccia (in italiano: 2.496)
    expect(celle.slice(1, 5).map(textOf)).toEqual(['69', (2496).toLocaleString('it'), '336', '0'])
    // «parziale» (qualche chiamata senza prezzo) è il dettaglio grigio accanto al costo
    expect(byTag(celle[5]!, 'span').map(textOf)).toEqual(['$0,012parziale', '$0,012', 'parziale'])
    expect(has(byTag(celle[5]!, 'span')[2]!, 'text-small', 'text-muted-foreground')).toBe(true)
    // una riga per cella: le righe restano da 52
    for (const c of celle) expect(byTag(c, 'span')[0]!.children.every((n) => n.tag === 'span')).toBe(true)
    const celleLocali = byTag(righe[1]!, 'td')
    // «locale» (un modello senza prezzo) non è una cifra: cella secondaria
    expect(textOf(celleLocali[5]!)).toBe('locale')
    expect(has(byTag(celleLocali[5]!, 'span')[0]!, 'text-small', 'text-muted-foreground')).toBe(true)
    expect(textOf(celleLocali[0]!)).toContain('locale-x')
    // i controlli di sistema guardano DENTRO il corpo che scorre (il guscio
    // del dialogo porta le sue misure min(…), che non sono di questa scheda)
    const dentro = settingsScroller(root)
    expect(textOffSystem(dentro)).toEqual([])
    expect(radiusOffSystem(dentro)).toEqual([])
    expect(measureOffSystem(dentro)).toEqual([])
  })

  /** Le celle di una tabella resa: per riga, il testo di ogni cella. */
  const celleDi = (root: HtmlNode): string[][] => byTag(byTag(root, 'tbody')[0]!, 'tr').map((tr) => byTag(tr, 'td').map((td) => textOf(td)))
  const intestazioniDi = (root: HtmlNode): string[] => byTag(byTag(root, 'table')[0]!, 'th').map(textOf)

  /** Il render della scheda «uso» tramite Settings (UsageTab non è più esportata). */
  const renderUso = (initial: Record<string, unknown>): HtmlNode => {
    setStoreStateForRender(useStore, { settingsOpen: true, settingsTab: 'uso' })
    return htmlOf(createElement(Settings, { usageInitial: initial } as never))
  }

  it('le tre viste cambiano l\u2019intestazione e il nome della prima colonna; senza chiamate lo dice, senza tabella', () => {
    const perBot = renderUso({ view: 'agent', rows: ROWS, modelRows: [], prices: {} })
    expect(intestazioniDi(perBot)[0]).toBe('bot')
    expect(celleDi(perBot).map((riga) => riga[0])).toEqual(['Bot', 'Sistema'])
    const perOrigine = renderUso({ view: 'source', rows: ROWS, modelRows: [], prices: {} })
    expect(intestazioniDi(perOrigine)[0]).toBe('origine')
    expect(celleDi(perOrigine).map((riga) => riga[0])).toEqual(['turno', 'suggerimento routine'])
    const senza = renderUso({ rows: [], modelRows: [], prices: {} })
    expect(byTag(senza, 'table')).toEqual([])
    expect(textOf(senza)).toContain('Nessuna chiamata nel periodo.')
  })
})
