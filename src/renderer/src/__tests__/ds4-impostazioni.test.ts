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
const { ChatProtection } = await import('../components/ChatProtection')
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
      expect(content.attrs.style, tab).toBe(tab === 'uso' ? 'max-width:var(--w-usage)' : 'max-width:var(--w-settings)')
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
    // folded until you look for one or are in one: the sections stay in sight
    const title = byTag(nav(renderTab('generale')), 'button').at(-1)!
    expect([textOf(title), title.attrs['aria-expanded']]).toEqual(['Bot', 'false'])
    const bot = byTag(nav(renderTab('bot:a_1')), 'button').at(-1)!
    expect([textOf(bot), accessibleName(bot), bot.attrs['aria-current']]).toEqual(['Conti', 'Impostazioni del bot · Conti', 'page'])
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
  const bot = (id: string, name: string): object => ({ id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 })
  const at = (day: number, hour: number): number => new Date(2026, 11, day, hour).getTime()
  const every = (kind: string, more: object = {}): object => ({ type: 'schedule', kind: 'every', every: kind, at: '09:00', mode: 'at', ...more })
  const routine = (id: number, agent_id: string, title: string, trigger: object, more: object = {}): object =>
    ({ id, agent_id, title, prompt: 'Leggi e riassumi.', schedule: '', enabled: 1, last_run: null, created_at: 1, trigger, next_run: null, ...more })
  const ROWS = [
    routine(1, 'a_2', 'Novità della settimana', every('week', { weekday: 5 }), { next_run: at(32, 9) }),
    routine(2, 'a_1', 'Controllo dei listini', every('week', { weekday: 1 }), { next_run: at(28, 9) }),
    routine(3, 'a_1', 'Riepilogo della posta', every('weekday'), { enabled: 0 })
  ]
  const page = (routinesInitial: object, store: object = {}): HtmlNode => {
    setStoreStateForRender(useStore, { agents: [bot('a_1', 'Bot'), bot('a_2', 'Ricerche')], activeId: 'a_1', mainAgentId: 'a_1', openGroupId: null, connectors: [], settingsTab: 'routine', ...store } as never)
    capture.els.length = 0
    return settingsScroller(htmlOf(createElement(Settings, { routinesInitial: { now: at(27, 11), rows: ROWS, ...routinesInitial } } as never)))
  }
  /** Presses the button that saves the card (the only primary one that can be off), and waits for what it does. */
  const save = async (): Promise<void> => {
    const button = capture.els.find((e) => typeof e.type !== 'string' && typeof e.props.onClick === 'function' && 'disabled' in e.props && e.props.variant === undefined)!
    ;(button.props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 0))
  }

  it('says whose each routine is, when it starts and if it is paused; a fault is always in view', () => {
    const root = page({ rows: [...ROWS, routine(4, 'a_2', 'Prezzi', { type: 'connector_poll', connectorId: 'shop', tool: 'x', args: {}, intervalMin: 5, idField: 'items[].id' }, { pollFailures: 5 })] })
    const rows = byTestId(root, 'routine-row').map(textOf)
    expect(rows).toContain('Controllo dei listiniBot, ogni settimana il lunedì alle 09:00')
    expect(rows).toContain('Riepilogo della postaBot, nei giorni feriali alle 09:00. In pausa')
    expect(rows.find((r) => r.startsWith('Prezzi'))).toContain('5 chiamate fallite')
    expect(findAll(root, (n) => n.attrs.role === 'switch').map((n) => n.attrs['aria-checked'])).toContain('false')
    expect(textOffSystem(root)).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('without a bot the choice stays, and nothing reads the chats', () => {
    const root = page({ form: {}, rows: [] }, { agents: [], activeId: null, mainAgentId: null })
    expect(byTestId(root, 'routine-owner')).toHaveLength(1)
    const suggest = byTag(root, 'button').find((b) => textOf(b) === 'Suggerisci dalle chat')!
    expect(suggest.attrs).toHaveProperty('disabled')
    expect(byTag(root, 'button').find((b) => textOf(b) === 'Crea routine')!.attrs).toHaveProperty('disabled')
  })

  it('a new routine is for the bot in use and starts from every day at 9; the list stays in view', () => {
    const root = page({ form: {} })
    const chosen = (id: string): string | undefined => byTag(byTestId(root, id)[0]!, 'option').find((n) => 'selected' in n.attrs)?.attrs.value
    expect(chosen('routine-owner')).toBe('a_1')
    expect(chosen('routine-every')).toBe('day')
    expect(byTestId(root, 'routine-at')[0]!.attrs.value).toBe('09:00')
    expect(byTestId(root, 'routine-row')).toHaveLength(3)
    expect(textOffSystem(root)).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
  })

  it('the calendar shows seven days, and the weekend only when something starts in it', () => {
    const days = (rows: object[]): string[] => findAll(byTestId(page({ view: 'calendar', rows }), 'routine-week')[0]!, (n) => n.tag === 'section').map(textOf)
    const week = days(ROWS)
    expect(week).toHaveLength(5)
    expect(week[0]).toMatch(/28.*9:00.*Controllo dei listini/)
    expect(week[4]).toMatch(/1.*9:00.*Novità della settimana/)
    // twenty-four starts in a day are one box
    const hourly = days([routine(5, 'a_1', 'Giacenze', { ...every('hour'), at: '00:15' }, { next_run: new Date(2026, 11, 27, 11, 15).getTime() })])
    expect(hourly).toHaveLength(7)
    expect(hourly[1]).toMatch(/0:15 e altre 23Giacenze/)
  })

  const MAIL = { type: 'connector_poll', preset: 'email', connectorId: 'gmail', tool: 'mcp__gmail__search', args: { query: 'da rossi', max: 5 }, intervalMin: 7, idField: 'threads[].id' }
  it('changing a mail or calendar routine keeps the search, the notice and the interval it had', async () => {
    for (const [trigger, seen] of [[MAIL, 'da rossi'], [{ ...MAIL, preset: 'calendar_event', connectorId: 'gcalendar', args: {}, offsetMinutes: 45 }, '45 minuti']] as const) {
      fakeApiCalls.length = 0
      const root = page({ form: { routine: routine(9, 'a_1', 'Ordini', trigger) } })
      const form = byTestId(root, 'routine-form')[0]!
      expect(JSON.stringify(byTag(form, 'input').map((n) => n.attrs.value)) + textOf(form)).toContain(seen)
      await save()
      expect(callsOf('updateRoutineTrigger').map((c) => (c.args[1] as { trigger: unknown }).trigger)).toEqual([trigger])
    }
  })

  const gmail = (inputNames: string[]): object => ({ connectors: [{ id: 'gmail', name: 'Gmail', state: { status: 'connected' }, tools: [{ name: 'mcp__gmail__search', description: 'Search mail messages', inputNames }] }] })
  it('the search of a mail routine travels under the name its tool gives it; when the tool takes none the field says so', async () => {
    const field = (form: HtmlNode): HtmlNode => byTag(form, 'input').find((n) => n.attrs.id === 'routine-query')!
    const trigger = { ...MAIL, args: { q: 'da rossi', max: 5 } }
    fakeApiCalls.length = 0
    const free = byTestId(page({ form: { routine: routine(9, 'a_1', 'Ordini', trigger) } }, gmail(['q', 'max'])), 'routine-form')[0]!
    expect(field(free).attrs).toMatchObject({ value: 'da rossi' })
    expect(textOf(free)).toContain('Lascia vuoto per tutte.')
    await save()
    expect(callsOf('updateRoutineTrigger').map((c) => (c.args[1] as { trigger: unknown }).trigger)).toEqual([trigger])

    const none = byTestId(page({ form: { routine: routine(9, 'a_1', 'Ordini', { ...MAIL, args: { max: 5 } }) } }, gmail(['max'])), 'routine-form')[0]!
    expect(field(none).attrs.disabled).toBe('')
    expect(textOf(none)).toContain('non permette di scegliere: la routine parte per ogni e-mail nuova')
  })

  it('a mail routine without a filter says it starts for every message, with «Modifica» beside it; it is not changed', () => {
    fakeApiCalls.length = 0
    const says = (args: object): string => textOf(byTestId(page({ rows: [routine(4, 'a_2', 'Posta', { ...MAIL, args })] }), 'routine-row')[0]!)
    expect(says({ max: 5 })).toBe('PostaRicerche. Parte per ogni e-mail nuova, senza filtroModifica')
    expect(says({ query: 'da rossi' })).not.toContain('senza filtro')
    // words under another name may be a filter written by hand
    expect(says({ labelIds: ['INBOX'] })).not.toContain('senza filtro')
    expect(callsOf('updateRoutineTrigger')).toEqual([])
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

  const LOGIN = { kind: 'login', key: 'login_1', label: 'Portale fornitori', origins: ['https://rossi.example'], hasTotp: true, createdAt: 1 }
  const inSystem = (root: HtmlNode): void => {
    expect(textOffSystem(root)).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(measureOffSystem(root)).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  }

  it('«Dei plugin»: righe di sola lettura, e «Apri la scheda» porta a QUELLA scheda, su «Account e bot»', () => {
    setStoreStateForRender(useStore, { settingsOpen: true, pluginOpen: false, pluginAt: null })
    capture.els.length = 0
    const root = htmlOf(createElement(VaultTab, { initial: { tab: 'plugins', plugins: PLUGINS } as never }))
    const riga = byTestId(root, 'vault-plugin-row-srv-token')[0]!
    expect(riga.attrs.role).toBeUndefined()
    expect(textOf(byTestId(riga, 'vault-plugin-name-srv-token')[0]!)).toBe('token')
    expect(textOf(byTestId(riga, 'vault-plugin-type-srv-token')[0]!)).toBe('Chiave di accesso')
    const apri = byTestId(riga, 'vault-plugin-open-srv-token')[0]!
    expect(textOf(apri)).toBe('Apri la scheda')
    expect(has(apri, 'h-control-sm', 'border-input')).toBe(true)
    const seconda = capture.els.find((e) => e.type === 'button' && e.props['data-testid'] === 'vault-plugin-open-srv-h')
    ;(seconda!.props.onClick as () => void)()
    const s = useStore.getState() as unknown as { settingsOpen: boolean; pluginAt: unknown }
    expect(s.settingsOpen).toBe(false)
    expect(s.pluginAt).toEqual({ kind: 'server', serverId: 'srv-h', tab: 'accounts' })
    inSystem(root)
  })

  it('un login: il modulo si apre sotto la sua riga, senza rileggere i valori, e dice che la chiave dei codici va riscritta', () => {
    const root = htmlOf(createElement(VaultTab, { initial: { tab: 'login', items: [LOGIN], editing: 'login_1' } as never }))
    const riga = byTestId(root, 'vault-item-login_1')[0]!
    expect(textOf(riga)).toBe('Portale fornitorihttps://rossi.example, con i codici temporaneiSostituisciElimina')
    const elimina = byTag(riga, 'button')[1]!
    expect(has(elimina, 'border-input', 'text-destructive')).toBe(true)
    expect(has(elimina, 'bg-destructive'), 'non è una conferma').toBe(false)
    const campi = byTag(byTestId(root, 'vault-form')[0]!, 'input')
    expect(campi.map((c) => [c.attrs.type ?? '', c.attrs.value ?? ''])).toEqual([['', 'Portale fornitori'], ['', 'https://rossi.example'], ['password', ''], ['password', ''], ['password', '']])
    expect(textOf(root)).toContain('altrimenti si perde')
    expect(textOf(byTestId(root, 'vault-add-login')[0]!)).toBe('Aggiungi un login')
    inSystem(root)
  })

  it('sostituire un login o un contatto rimanda il suo id, così non ne nasce un secondo; aggiungere no', () => {
    const salva = (initial: object, method: 'vaultSaveLogin' | 'vaultSaveContact'): unknown => {
      stubApiMethod(method, () => ({ id: 'x' }))
      capture.els.length = 0
      htmlOf(createElement(VaultTab, { initial: initial as never }))
      const prima = callsOf(method).length
      const bottone = capture.els.filter((e) => e.type === 'button' && e.props.onClick !== undefined && 'disabled' in e.props)
      const modulo = bottone[bottone.length - 2]!
      ;(modulo.props.onClick as () => void)()
      expect(callsOf(method)).toHaveLength(prima + 1)
      return callsOf(method)[prima]
    }
    const contatto = { kind: 'contact', key: 'contact_1', label: 'Ordini Rossi', createdAt: 1 }
    const dati = { id: 'contact_1', name: 'Ordini Rossi', emails: ['ordini@rossi.example'], phones: [] }
    expect(JSON.stringify(salva({ tab: 'login', items: [LOGIN], editing: 'login_1' }, 'vaultSaveLogin'))).toContain('"id":"login_1"')
    expect(JSON.stringify(salva({ tab: 'login', items: [LOGIN], editing: 'new' }, 'vaultSaveLogin'))).not.toContain('"id"')
    expect(JSON.stringify(salva({ tab: 'contatti', items: [contatto], contacts: { contact_1: dati }, editing: 'contact_1' }, 'vaultSaveContact'))).toContain('"id":"contact_1"')
  })

  it('un contatto mostra la sua email; una concessione il login, il sito e da quando', () => {
    const contatto = { kind: 'contact', key: 'c1', label: 'Ordini Rossi', createdAt: 1 }
    const contatti = htmlOf(createElement(VaultTab, { initial: { tab: 'contatti', items: [contatto], contacts: { c1: { id: 'c1', name: 'Ordini Rossi', emails: ['ordini@rossi.example'], phones: [] } } } as never }))
    expect(textOf(byTestId(contatti, 'vault-item-c1')[0]!)).toBe('Ordini Rossiordini@rossi.exampleModificaElimina')
    const concessioni = htmlOf(createElement(VaultTab, { initial: { tab: 'concessioni', grants: [{ id: 1, loginId: 'login_1', label: 'Portale fornitori', origin: 'https://rossi.example', agentId: 'a_1', createdAt: new Date(2025, 11, 22).getTime() }, { id: 2, loginId: 'login_2', label: 'Banca', origin: 'https://banca.example', agentId: null, createdAt: new Date(2025, 11, 8).getTime() }] } as never }))
    expect(textOf(concessioni)).toContain('Portale fornitori su rossi.example')
    expect(textOf(concessioni)).toMatch(/, dal 22 dicembre 2025\s*Revoca/)
    expect(textOf(concessioni)).toMatch(/Tutti i bot, dall’8 dicembre 2025\s*Revoca/)
  })

  it('la protezione delle chat dice che cosa resta in chiaro in ogni stato, e che cosa si perde finché non è attiva', () => {
    for (const state of ['available', 'active', 'failed'] as const) {
      const testo = textOf(htmlOf(createElement(ChatProtection, { initial: state as never })))
      expect(testo, state).toContain('Allegati, metadati, attività, memoria, registri e copie precedenti possono restare in chiaro.')
      expect(testo.includes('perdi le chat'), state).toBe(state !== 'active')
      expect(testo.includes('Prepara la chiave'), state).toBe(state !== 'active')
    }
  })

  it('nel sorgente della Cassaforte non c\u2019è più nessuna emoji (le icone sono lucide) — e nessuna regola di DS6 è rotta', () => {
    expect(scan().filter((v) => v.file === 'components/VaultSettings.tsx')).toEqual([])
  })
})

describe('DS4 Impostazioni: Approvazioni', () => {
  const renderApprovals = (initial?: { mode?: unknown; cfg?: unknown; error?: 'save' | 'load'; saving?: boolean; grants?: unknown; allRules?: boolean; addingRule?: unknown; ruleError?: 'save' | 'unknown' }): HtmlNode => {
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

  it('ciò che il bot può solo proporre non si dice consentito: decide la persona', () => {
    capture.els.length = 0
    const proposte = ['install_plugin', 'add_mcp_server', 'offer_connector', 'offer_mcp_window', 'offer_enable_plugin']
    setStoreStateForRender(useStore, {
      settingsOpen: true,
      permissions: { default: 'needs_approval', rules: [...proposte, 'recall_memory'].map((tool) => ({ tool, pattern: '*', mode: 'always_allow' })) }
    } as never)
    const testo = textOf(htmlOf(createElement(ApprovalsPage, { initial: { mode: 'ask', cfg: CFG, grants: [], allRules: true } } as never)))
    expect(testo.split('Può proporlo, decidi tu')).toHaveLength(proposte.length + 1)
    expect(testo.split('Sempre consentito')).toHaveLength(2)
  })

  it('una regola nuova: solo gli strumenti che rispondono a una regola, e si salva senza toccare le altre', async () => {
    fakeApiCalls.length = 0
    const root = renderApprovals({ mode: 'ask', cfg: CFG, grants: [], addingRule: true })
    const modulo = byTestId(root, 'add-rule')[0]!
    expect(byTag(byTag(modulo, 'select')[0]!, 'option').map(textOf)).toEqual(['Comandi'])
    expect(byTag(modulo, 'input').map((x) => x.attrs.id)).toEqual(['rule-command'])
    const regole = { default: 'needs_approval', rules: [{ tool: 'run-command', pattern: 'curl', mode: 'blocked' }] }
    stubApiMethod('changePermissions', () => regole)
    const aggiungi = capture.els.find((e) => typeof e.props.onAdd === 'function')!.props.onAdd as (r: unknown) => Promise<void>
    await aggiungi({ tool: 'run-command', pattern: 'curl', mode: 'blocked' })
    // parte solo la scelta fatta, con ciò che la persona vedeva: se nel frattempo è cambiata, il motore la rifiuta
    expect(callsOf('changePermissions').map((c) => c.args[0])).toEqual([{ rules: [{ tool: 'run-command', pattern: 'curl', mode: 'blocked', seen: 'needs_approval' }] }])
    expect(callsOf('setPermissions')).toEqual([])
    // sullo schermo va la risposta del motore
    expect((useStore.getState() as unknown as { permissions: unknown }).permissions).toEqual(regole)
  })

  it('«Togli» manda anche il modo che si vedeva, e solo quella regola', async () => {
    fakeApiCalls.length = 0
    renderApprovals({ mode: 'ask', cfg: CFG, grants: [] })
    stubApiMethod('changePermissions', () => ({ default: 'needs_approval', rules: [] }))
    const togli = capture.els.find((e) => e.props.variant === 'destructive' && e.props.size === 'sm')!
    ;(togli.props.onClick as () => void)()
    expect(callsOf('changePermissions').map((c) => c.args[0])).toEqual([{ rules: [{ tool: 'run-command', pattern: 'ls', mode: null, seen: 'always_allow' }] }])
  })

  it('una regola che lascia passare più di oggi lo dice prima del salvataggio; un salvataggio fallito si vede', () => {
    const modulo = (mode: string, pattern = 'curl'): string => textOf(byTestId(renderApprovals({ mode: 'ask', cfg: CFG, grants: [], addingRule: { tool: 'run-command', pattern, mode } }), 'add-rule')[0]!)
    // what a block does not stop is said only where a block on one command is chosen
    expect(modulo('blocked')).toContain('non ferma una copia con un altro nome')
    expect(modulo('needs_approval')).not.toContain('non ferma una copia')
    expect(modulo('always_allow')).toContain('Oggi chiede prima. Con questa regola può non chiedere più.')
    // sudo e simili: la regola da sola non basta, ma nel computer isolato può passare: nessuna promessa
    expect(modulo('always_allow', 'sudo')).toContain('Homun può chiedere comunque')
    expect(modulo('always_allow', 'sudo')).not.toContain('ogni volta')
    expect(modulo('needs_approval')).not.toContain('Oggi')
    expect(modulo('blocked')).not.toContain('Oggi')
    const fallita = renderApprovals({ mode: 'ask', cfg: CFG, grants: [], ruleError: 'save' })
    expect(findAll(fallita, (n) => n.attrs.role === 'alert').map(textOf)).toContain('Scelta non salvata. Riprova.')
    const ignote = renderApprovals({ mode: 'ask', cfg: CFG, grants: [], ruleError: 'unknown' })
    expect(findAll(ignote, (n) => n.attrs.role === 'alert').map(textOf)).toContain('Non riesco a leggere le regole in vigore. Quelle qui sopra possono essere vecchie.')
    expect(byTestId(ignote, 'rules-retry')).toHaveLength(1)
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

  const FONTI = { tests: { ollama: { ok: true, models: [{ id: 'a:7b' }, { id: 'b:cloud' }] }, custom_1: { ok: false } }, chain: [{ providerId: 'ollama', model: 'x' }], reviewer: { enabled: true, providerId: null, model: null, allowRules: [], blockRules: [] }, mode: 'auto' }
  const pagina = (initial: object): HtmlNode => htmlOf(createElement(ModelsPage, { initial } as never))

  it('le fonti: logo da 32, dove stanno e quanti modelli, lo stato in parole, «Apri»', () => {
    const righe = byTestId(pagina(FONTI), 'source-row')
    expect(righe).toHaveLength(2)
    expect(textOf(righe[0])).toContain('Sul tuo Mac, 2 modelli. Uno è nel cloud di Ollama, a consumo')
    expect(byTag(righe[0]!, 'button').map(textOf)).toEqual(['Apri'])
    expect(byTag(righe[0]!, 'button')[0]!.attrs['aria-label']).toBe('Apri Ollama (locale)')
    expect(textOf(righe[1])).toContain('Non risponde')
    expect(byTag(righe[1]!, 'button').map(textOf)).toEqual(['Riprova', 'Apri'])
    expect(findAll(righe[0]!, (n) => has(n, 'size-8'))).toHaveLength(1)
    // il nome intero si legge al passaggio
    expect(byTag(righe[0]!, 'span').some((x) => x.attrs.title === 'Ollama (locale)')).toBe(true)
    // prima che rispondano non si inventa un numero
    expect(textOf(byTestId(pagina({}), 'source-row')[0])).toContain('Sul tuo Mac…')
  })

  it('una riserva si toglie dalla sua riga; con due si può anche cambiare l’ordine; senza la catena letta non se ne aggiungono', () => {
    const nomi = (root: HtmlNode): string[] => byTag(root, 'button').map((b) => b.attrs['aria-label'] ?? textOf(b))
    const una = nomi(pagina(FONTI))
    expect(una.filter((n) => n === 'Togli la riserva')).toHaveLength(1)
    expect(una).not.toContain('Altre azioni')
    expect(una).toContain('Aggiungi riserva')
    expect(una).toContain('Limiti per modello')
    const due = nomi(pagina({ ...FONTI, chain: [...FONTI.chain, { providerId: 'ollama', model: 'y' }] }))
    expect(due.filter((n) => n === 'Altre azioni')).toHaveLength(2)
    expect(nomi(pagina({}))).not.toContain('Aggiungi riserva')
  })

  it('con «Approva per me» senza un modello, la riga delle approvazioni lo dice e porta alla pagina giusta', () => {
    const avviso = byTag(pagina(FONTI), 'p').find((x) => textOf(x).startsWith('Nessun revisore.'))!
    expect(has(avviso, 'text-waiting')).toBe(true)
    expect(byTag(avviso, 'button').map(textOf)).toEqual(['Vai ad Approvazioni'])
    expect(textOf(pagina({ ...FONTI, mode: 'ask' }))).not.toContain('Nessun revisore.')
  })

  it('la pagina sta sui token del sistema', () => {
    const root = pagina(FONTI)
    const classi = classiSenzaPezzi(root)
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(classi.filter((c) => MEASURE_OFF_SYSTEM.test(c))).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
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

describe('DS4 Impostazioni: «Aggiungi una fonte»', () => {
  beforeEach(() => { setStoreStateForRender(useStore, { providers: [{ id: 'a', name: 'Anthropic', kind: 'anthropic', baseUrl: '', enabled: true, hasKey: true }], agents: [{ id: 'a_1', name: 'Bot', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }], mainAgentId: 'a_1' } as never) })
  const scheda = (props: object = {}): HtmlNode => htmlOf(createElement(AddProviderSheet, { inline: true, onClose: () => undefined, onSaved: () => undefined, ...props } as never))
  const bottone = (root: HtmlNode, nome: string): HtmlNode | undefined => byTag(root, 'button').find((b) => textOf(b) === nome)

  it('con una chiave: parte dal primo servizio non ancora collegato; senza chiave non si prova né si collega', () => {
    const root = scheda()
    expect(byTag(root, 'button').filter((b) => b.attrs.role === 'radio').map((b) => [textOf(b), b.attrs['aria-checked']])).toEqual([['Con una chiave', 'true'], ['Sul tuo Mac', 'false'], ['Un altro server', 'false']])
    expect(byTag(byTag(root, 'select')[0]!, 'option').find((o) => 'selected' in o.attrs)!.attrs.value).toBe('openai')
    const chiave = findAll(root, (n) => n.attrs.id === 'sandbot-addprovider-key')[0]!
    expect(chiave.attrs.type).toBe('password')
    expect('disabled' in bottone(root, 'Prova')!.attrs).toBe(true)
    expect('disabled' in bottone(root, 'Collega')!.attrs).toBe(true)
    expect(has(bottone(root, 'Collega')!, 'bg-primary')).toBe(true)
    expect(textOf(root)).toContain('La chiave resta nel Portachiavi del Mac.')
    expect(bottone(root, 'Avanzate')).toBeTruthy()
    const classi = classiSenzaPezzi(root)
    expect(classi.filter((c) => OFF_SYSTEM_SIZE.test(c))).toEqual([])
    expect(radiusOffSystem(root)).toEqual([])
    expect(iconsOffSize(root)).toEqual([])
  })

  it('sul tuo Mac: le due app, e «Collega» solo quando una c’è', () => {
    const root = scheda({ initialKind: 'ollama' })
    expect(textOf(root)).toContain('Ollama')
    expect(textOf(root)).toContain('LM Studio')
    expect(textOf(root)).not.toContain('Portachiavi')
    expect('disabled' in bottone(root, 'Collega')!.attrs).toBe(true)
  })

  it('un altro server: nome, indirizzo e chiave facoltativa', () => {
    const root = scheda({ initialKind: 'openai-compatible' })
    expect(byTag(root, 'label').map(textOf)).toEqual(['Nome', 'Indirizzo', 'Chiave, se il server la chiede'])
    expect(textOf(root)).toContain('Qualsiasi servizio compatibile OpenAI.')
  })
})

describe('DS4 Impostazioni: «Uso e costi»', () => {
  const use = (providerId: string, providerKind: string, model: string, o: Record<string, unknown> = {}): Record<string, unknown> =>
    ({ providerId, providerKind, model, calls: 3, input: 10, output: 5, cacheRead: 0, cacheWrite: 0, costUsd: 1, costPartial: false, source: 'turn', agentId: 'a1', agentName: 'Bot', ...o })
  const PAID = use('p1', 'openai', 'gpt', { calls: 69, input: 2496, output: 84_300, cacheRead: 1_200_000, costUsd: 3.9 })
  const LOCAL = use('p2', 'ollama', 'llama', { costUsd: null, source: 'routine-suggest', agentId: null, agentName: null })
  const UNPRICED = use('p3', 'openai-compatible', 'mistral', { costUsd: null })

  const renderUse = (usageInitial: Record<string, unknown>): HtmlNode => {
    setStoreStateForRender(useStore, { settingsOpen: true, settingsTab: 'uso', providers: [
      { id: 'p2', name: 'Ollama', kind: 'ollama', baseUrl: 'http://127.0.0.1:9' }, { id: 'p3', name: 'Servizio', kind: 'openai-compatible', baseUrl: 'https://modelli.example/v1' }, { id: 'p4', name: 'Zeta', kind: 'zai', baseUrl: 'https://zeta.example' }
    ] } as never)
    return htmlOf(createElement(Settings, { usageInitial } as never))
  }
  const heads = (root: HtmlNode): string[] => byTag(root, 'th').map(textOf)
  const cells = (root: HtmlNode): string[][] => byTag(byTag(root, 'tbody')[0]!, 'tr').map((tr) => byTag(tr, 'td').map(textOf))
  const totals = (root: HtmlNode): string[] => byTag(root, 'dd').map((n) => textOf(n).replace(/\u00a0/g, ' '))

  it('the cost is the large number, with the requests beside it; a local model does not make it a minimum', () => {
    const root = renderUse({ rows: [PAID, LOCAL], works: { works: 37, callsOutside: 4 } })
    expect(findAll(root, (n) => n.attrs.role === 'radiogroup').map((g) => byTag(g, 'button').map(textOf))).toEqual([
      ['Oggi', '7 giorni', '30 giorni', 'Questo mese'], ['Per modello', 'Per bot', 'Per origine']
    ])
    expect(byTag(root, 'dt').map(textOf)).toEqual(['Costo degli ultimi 7 giorni', 'Lavori', 'Richieste ai modelli'])
    expect(totals(root)).toEqual(['3,90 $', '37', '72'])
    expect(findAll(root, (n) => n.attrs.title === 'Richieste ai modelli fuori da un lavoro: 4')).toHaveLength(1)
    expect(byTag(root, 'dd').map((n) => has(n, 'text-figure', 'font-semibold'))).toEqual([true, false, false])
    const inside = settingsScroller(root)
    for (const check of [textOffSystem, radiusOffSystem, measureOffSystem]) expect(check(inside)).toEqual([])
  })

  it('a service with a compatible address is not «gratis»: its cost is unknown, and the total is a minimum', () => {
    const modelRows = [PAID, UNPRICED]
    expect(totals(renderUse({ rows: modelRows }))[0]).toBe('≥ 3,90 $')
    const byBot = renderUse({ view: 'agent', rows: [use('p1', 'ollama', 'x', { costUsd: null, agentName: 'Conti' })], modelRows })
    expect(totals(byBot)[0]).toBe('≥ 3,90 $')
    // the kind on the row of a bot is that of any one of its models: it cannot say that the bot costs nothing
    expect(cells(byBot)[0]!.at(-1)).toBe('—')
  })

  it('the table: rounded text, the cache counted as read, «gratis» for a local model, the source before its name', () => {
    const root = renderUse({ rows: [PAID, LOCAL, UNPRICED] })
    expect(heads(root)).toEqual(['Modello', 'Richieste', 'Testo letto', 'Testo scritto', 'Costo'])
    expect(byTag(root, 'th').map((h) => has(h, 'text-right'))).toEqual([false, true, true, true, true])
    expect(cells(root).map((r) => r.map((c) => c.replace(/\u00a0/g, ' ')))).toEqual([
      ['gpt', '69', '1,2 mln', '84 mila', '3,90 $'], ['Ollama, llama', '3', '10', '5', 'gratis'], ['mistral', '3', '10', '5', '—']
    ])
    // the engine takes a price for it too, so the page lets the person write one
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'price-row').map(textOf)).toEqual(['Servizio, mistralSenza un prezzo il suo costo non entra nel totale.Aggiungi prezzo'])
    expect(textOf(root)).toContain('Se un modello non ha un prezzo noto, il costo mostrato è il minimo.')
  })

  it('by bot and by origin the first column changes; no requests and a failed reading are two different things', () => {
    const byBot = renderUse({ view: 'agent', rows: [PAID, LOCAL] })
    expect([heads(byBot)[0], ...cells(byBot).map((r) => r[0])]).toEqual(['Bot', 'Bot', 'Sistema'])
    const byOrigin = renderUse({ view: 'source', rows: [PAID, LOCAL] })
    expect([heads(byOrigin)[0], ...cells(byOrigin).map((r) => r[0])]).toEqual(['Origine', 'Chat e routine', 'Suggerimenti di routine'])
    const none = renderUse({ rows: [] })
    expect(byTag(none, 'table')).toEqual([])
    expect(textOf(none)).toContain('Nessuna richiesta nel periodo.')
    const failed = textOf(renderUse({ failed: true }))
    expect(failed).toContain('Non riesco a leggere l’uso dei modelli.')
    expect(failed).not.toContain('Nessuna richiesta')
  })

  it('the prices are rows; one opens in its place', () => {
    const prices = { p2: { llama: { input: 0, output: 0.5 } } }
    const NEW = use('p4', 'zai', 'glm', { costUsd: null })
    const closed = renderUse({ rows: [PAID, LOCAL, NEW], prices })
    const rows = findAll(closed, (n) => n.attrs['data-testid'] === 'price-row').map((n) => textOf(n).replace(/\u00a0/g, ' '))
    expect(rows).toEqual([
      'Zeta, glmSenza un prezzo il suo costo non entra nel totale.Aggiungi prezzo',
      'Ollama, llamaEntrata 0 $, uscita 0,50 $ per milione di tokenModifica'
    ])
    const open = renderUse({ rows: [PAID, LOCAL, NEW], prices, editing: 'p2|llama' })
    const form = findAll(open, (n) => n.attrs['data-testid'] === 'price-form')[0]!
    expect(byTag(form, 'input').map((n) => n.attrs.value)).toEqual(['0', '0.5'])
    expect(byTag(form, 'button').map(textOf)).toEqual(['Salva', 'Annulla', 'Togli il prezzo'])
  })
})
