// fase comandi-mac (CM-B, tappa 2): la card di comando_mac nel modello UNICO
// delle scelte (A1, approvalChoicesOf) — «Consenti sempre» per questo bot o
// per tutti i bot, dalla card IN CHAT e dal centro «Da approvare» (stesso
// modello, l'ambito arriva al preload con resolveApproval(…, via, scope)); la
// voce spenta col motivo (mdfind, i comandi che parlano coi servizi del Mac);
// le card col meta vecchio (macCommandAlwaysAsk) solo Consenti e Rifiuta.
// CM-C: Impostazioni › Approvazioni mostra la concessione di tutti i bot col
// nome leggibile. Il repo non ha Testing Library (niente download): si rende
// con react-dom/server come i test della card e del centro (render-helper).
import './render-helper-install'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { callsOf } from './render-helper-install'
import type { ApprovalsCenterRow, TranscriptEntry } from '../../../shared/types'

// le props degli elementi resi (per «cliccare» le voci del menu: l'HTML
// statico non porta gli handler)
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
vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// il menu si rende PASSANTE: le voci si vedono nell'HTML statico, come farebbe il menu APERTO
vi.mock('../components/ui/dropdown-menu', () => {
  const pass = (tag: string) => ({ children, ...rest }: { children?: unknown } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, ...rest }, children as never)
  return {
    DropdownMenu: pass('dropdown'),
    DropdownMenuTrigger: pass('dropdown-trigger'),
    DropdownMenuContent: pass('dropdown-content'),
    DropdownMenuItem: pass('dropdown-item'),
    DropdownMenuSeparator: pass('dropdown-sep')
  }
})

const { approvalChoicesOf, approvalChoiceId, approvalChoiceReason, approvalRuleOffered, grantDisplayName, grantKindOf } = await import('../lib/approval-app')
const { ApprovalCard } = await import('../components/ApprovalCard')
const { ApprovalsCenter } = await import('../components/ApprovalsCenter')
const { ApprovalsPage } = await import('../components/settings/ApprovalsPage')
const { useStore } = await import('../store')

// ---- i dati: quelli che il loop scrive nel meta della card (loop.ts, la entry kind «approval») ----

/** livello 2: la riga NON è di sola lettura (sed), ma si può concedere per chiave — «Consenti sempre» offerto */
const LIVELLO_2 = {
  tool: 'comando_mac', input: { command: "ls ~/Projects/competitoor/idra | sed -n '1,20p'" },
  keys: ['ls', 'sed'], neverAuto: true,
  macCommandAlways: { offered: true, readOnly: false },
  ui: [{ id: 'approval.macNotReadOnly', values: { key: 'sed' } }, { id: 'approval.rcRequires', values: { key: 'ls' } }, { id: 'approval.rcRequires', values: { key: 'sed' } }]
}
/** livello 1 (sola lettura, primo uso): «per questo turno» e «sempre», come oggi, più l'ambito */
const LIVELLO_1 = {
  tool: 'comando_mac', input: { command: 'ls ~/Projects/competitoor/idra | head -50' },
  keys: ['ls', 'head'],
  macCommandAlways: { offered: true, readOnly: true },
  ui: [{ id: 'approval.rcRequires', values: { key: 'ls' } }, { id: 'approval.rcRequires', values: { key: 'head' } }]
}
/** mdfind: l'indice di Spotlight — parla con un SERVIZIO del Mac, mai «sempre» (voce spenta col motivo) */
const MDFIND = {
  tool: 'comando_mac', input: { command: 'mdfind -onlyin ~/Projects/competitoor/idra klima' },
  keys: [], neverAuto: true,
  macCommandAlways: { offered: false, readOnly: false, reason: 'service', key: 'mdfind' },
  ui: [{ id: 'approval.macNotReadOnly', values: { key: 'mdfind' } }]
}
/** un comando che ne esegue altri: spento col motivo che il catalogo ha GIÀ (meta.ui) */
const BASH = {
  tool: 'comando_mac', input: { command: 'bash -c "ls ~/Projects/competitoor/idra"' },
  keys: [], neverAuto: true,
  macCommandAlways: { offered: false, readOnly: false, reason: 'neverAuto', key: 'bash', ui: { id: 'approval.rcRunsCommands', values: { key: 'bash' } } },
  ui: [{ id: 'approval.macNotReadOnly', values: { key: 'bash' } }]
}

const entryOf = (meta: Record<string, unknown>, id: number): TranscriptEntry => ({
  id, agentId: 'a-bot', kind: 'approval', role: 'system', content: 'comando_mac: chiede',
  meta: { approvalId: 'ap-' + id, status: 'pending', ...meta }, createdAt: 1_000
})
const rowOf = (meta: Record<string, unknown>): ApprovalsCenterRow => ({
  agentId: 'a-bot', agentName: 'Competitoor', parentId: null, parentName: null, fromSubagent: false,
  botId: 'a-bot', botName: 'Competitoor', squad: null,
  approvalId: 'ap-1', entryId: 1, tool: 'comando_mac', phrase: 'Competitoor vuole eseguire un comando sul Mac',
  category: 'mac', why: null, when: 1_000, isDraft: false, preview: null, meta
})

// ---- il supporto del render ----

/** i testid delle scelte resi (card o centro), nell'ordine */
const choiceIds = (root: HtmlNode): string[] =>
  findAll(root, (n) => (n.attrs['data-testid'] ?? '').startsWith('approval-choice-'))
    .map((n) => String(n.attrs['data-testid']).slice('approval-choice-'.length))
const byTestid = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
const hasTestid = (root: HtmlNode, id: string): boolean => byTestid(root, id).length > 0
/** una voce spenta: Radix la marca data-disabled / aria-disabled */
const spenta = (n: HtmlNode): boolean => n.attrs['data-disabled'] !== undefined || n.attrs['aria-disabled'] === 'true' || n.attrs.disabled !== undefined
const choiceText = (root: HtmlNode, id: string): string => textOf(byTestid(root, `approval-choice-${id}`)[0]!)

function renderCard(meta: Record<string, unknown>): HtmlNode {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    agents: [{ id: 'a-bot', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1, createdBy: null, section: null, parentId: null, avatar: null }],
    activeId: 'a-bot', entries: [entryOf(meta, 1)], approvalsOpen: false, approvalsAll: [], approvalsSnoozed: {}
  })
  // il nome del bot viene dallo store (il bot attivo: «Competitoor»), come in chat
  return parseHtml(renderHtml(createElement(ApprovalCard, { entry: entryOf(meta, 1) })))
}
function renderCenter(meta: Record<string, unknown>): HtmlNode {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    approvalsAll: [rowOf(meta)], approvalsSnoozed: {}, approvalsOpen: true, approvalsFocusId: null,
    approvalsBannerCollapsed: false, groups: [], agents: [], entries: [], activeId: 'a-bot',
    openGroupId: null, activityOpen: false, openLibraryId: null, approvalsQueueOpen: false
  })
  return parseHtml(renderHtml(createElement(ApprovalsCenter)))
}
function renderPage(grants: unknown[]): HtmlNode {
  setStoreStateForRender(useStore, { settingsOpen: true, permissions: { default: 'needs_approval', rules: [] } } as never)
  return parseHtml(renderHtml(createElement(ApprovalsPage, {
    initial: { mode: 'ask', cfg: { enabled: false, providerId: null, model: null, allowRules: [], blockRules: [] }, grants }
  } as never)))
}
/** la voce del menu col testid cercato, PRIMA del render: invoca il suo VERO handler */
const clickChoice = (renderFn: () => HtmlNode, testid: string): boolean => {
  renderFn()
  const el = capture.els.find((e) => e.props['data-testid'] === testid)
  if (!el || typeof el.props.onClick !== 'function') return false
  ;(el.props.onClick as () => void)()
  return true
}
const lastResolve = (): unknown[] => callsOf('resolveApproval').at(-1)!.args

// ---- 1. il modello ----

// il motivo è un testo del catalogo: Lingui vuole la lingua attiva anche nei test PURI
beforeAll(() => { renderHtml(createElement('span', null, 'x')) })

describe('fase comandi-mac: il modello unico delle scelte per comando_mac', () => {
  it('livello 2 offerto: DUE voci «Consenti sempre» (questo bot, tutti i bot) — niente «per questo turno»', () => {
    expect(approvalChoicesOf('comando_mac', LIVELLO_2)).toEqual([
      { kind: 'always', scope: 'bot' },
      { kind: 'always', scope: 'all' }
    ])
    expect(approvalChoicesOf('comando_mac', LIVELLO_2).some((c) => c.kind === 'turn')).toBe(false)
  })

  it('livello 1 offerto: «per questo turno» come oggi, poi le due voci «Consenti sempre»', () => {
    expect(approvalChoicesOf('comando_mac', LIVELLO_1)).toEqual([
      { kind: 'turn' },
      { kind: 'always', scope: 'bot' },
      { kind: 'always', scope: 'all' }
    ])
  })

  it('«Crea una regola» solo dove la offre oggi: livello 1 sì, livello 2 no (gli altri strumenti come prima)', () => {
    expect(approvalRuleOffered('comando_mac', LIVELLO_1)).toBe(true)
    expect(approvalRuleOffered('comando_mac', LIVELLO_2)).toBe(false)
    expect(approvalRuleOffered('comando_mac', MDFIND)).toBe(false)
    expect(approvalRuleOffered('run-command', { tool: 'run-command' })).toBe(true)
    expect(approvalRuleOffered('scrivi_file', { tool: 'scrivi_file', fileWrite: {} })).toBe(true)
  })

  it('mdfind (servizio del Mac): UNA voce «Consenti sempre», spenta, col motivo composto per l’utente', () => {
    const scelte = approvalChoicesOf('comando_mac', MDFIND)
    expect(scelte).toHaveLength(1)
    expect(scelte[0]!.kind).toBe('always')
    expect(scelte[0]!.disabled).toBe(true)
    expect(scelte[0]!.scope).toBe('bot')
    expect(approvalChoiceReason(scelte[0]!)).toBe('mdfind usa un servizio del Mac: si concede una volta per volta.')
  })

  it('un comando che ne esegue altri: la voce spenta col motivo del catalogo (meta.ui), niente turno al livello 2', () => {
    const scelte = approvalChoicesOf('comando_mac', BASH)
    expect(scelte.map((c) => [c.kind, c.disabled === true])).toEqual([['always', true]])
    expect(approvalChoiceReason(scelte[0]!)).toBe('bash esegue altri comandi')
  })

  it('livello 1 senza «sempre»: «per questo turno» resta, la voce «Consenti sempre» è spenta col motivo', () => {
    const scelte = approvalChoicesOf('comando_mac', {
      tool: 'comando_mac', input: { command: 'rg --pre ./x.sh klima' }, keys: ['rg'],
      macCommandAlways: { offered: false, readOnly: true, reason: 'neverAuto', key: 'rg', ui: { id: 'approval.rcRunsCommands', values: { key: 'rg' } } }
    })
    expect(scelte.map((c) => [c.kind, c.disabled === true])).toEqual([['turn', false], ['always', true]])
    expect(approvalChoiceReason(scelte[1]!)).toBe('rg esegue altri comandi')
  })

  it('la card col meta vecchio (macCommandAlwaysAsk): nessuna scelta, come oggi', () => {
    expect(approvalChoicesOf('comando_mac', { tool: 'comando_mac', macCommandAlwaysAsk: true })).toEqual([])
  })

  it('l’id della voce: quello di sempre, «always-all» solo per «tutti i bot»', () => {
    expect(approvalChoiceId({ kind: 'always', scope: 'bot' })).toBe('always')
    expect(approvalChoiceId({ kind: 'always', scope: 'all' })).toBe('always-all')
    expect(approvalChoiceId({ kind: 'turn' })).toBe('turn')
  })
})

// ---- 2. la card in chat ----

describe('fase comandi-mac: la card di comando_mac in chat', () => {
  it('livello 2: il menu ha le due voci, niente «per questo turno» né «Crea una regola»', () => {
    const root = renderCard(LIVELLO_2)
    expect(hasTestid(root, 'approval-altre-scelte')).toBe(true)
    expect(choiceIds(root)).toEqual(['always', 'always-all'])
    expect(choiceText(root, 'always')).toBe('Consenti sempre a Competitoor')
    expect(choiceText(root, 'always-all')).toBe('Consenti sempre a tutti i bot')
    expect(textOf(root)).not.toContain('Per questo turno')
    expect(textOf(root)).not.toContain('Crea una regola')
  })

  it('livello 2: «Consenti sempre a tutti i bot» chiama resolveApproval con l’ambito all (fino al preload)', () => {
    expect(clickChoice(() => renderCard(LIVELLO_2), 'approval-choice-always-all')).toBe(true)
    expect(lastResolve()).toEqual(['a-bot', 'ap-1', 'allow', 'always', 'chat', 'all'])
  })

  it('livello 2: «Consenti sempre a <bot>» chiama resolveApproval con l’ambito bot', () => {
    expect(clickChoice(() => renderCard(LIVELLO_2), 'approval-choice-always')).toBe(true)
    expect(lastResolve()).toEqual(['a-bot', 'ap-1', 'allow', 'always', 'chat', 'bot'])
  })

  it('livello 1: «per questo turno», le due voci «Consenti sempre» e «Crea una regola»', () => {
    const root = renderCard(LIVELLO_1)
    expect(choiceIds(root)).toEqual(['turn', 'always', 'always-all'])
    expect(textOf(root)).toContain('Crea una regola')
    expect(clickChoice(() => renderCard(LIVELLO_1), 'approval-choice-always-all')).toBe(true)
    expect(lastResolve()).toEqual(['a-bot', 'ap-1', 'allow', 'always', 'chat', 'all'])
  })

  it('mdfind: la voce «Consenti sempre» c’è, spenta, col motivo visibile', () => {
    const root = renderCard(MDFIND)
    expect(choiceIds(root)).toEqual(['always'])
    const voce = byTestid(root, 'approval-choice-always')[0]!
    expect(spenta(voce)).toBe(true)
    expect(textOf(voce)).toContain('Consenti sempre a Competitoor')
    expect(textOf(voce)).toContain('mdfind usa un servizio del Mac: si concede una volta per volta.')
    expect(textOf(root)).not.toContain('Crea una regola')
  })

  it('la card col meta vecchio: solo Consenti e Rifiuta, niente menu', () => {
    const root = renderCard({ tool: 'comando_mac', input: { command: 'echo x > file.txt' }, macCommandAlwaysAsk: true })
    expect(hasTestid(root, 'approval-altre-scelte')).toBe(false)
    expect(choiceIds(root)).toEqual([])
    expect(byTestid(root, 'approval-allow')).toHaveLength(1)
  })
})

// ---- 3. il centro «Da approvare»: lo STESSO modello ----

describe('fase comandi-mac: il centro «Da approvare» mostra le stesse voci', () => {
  it('livello 2: le due voci della card; «tutti i bot» passa l’ambito al preload dal centro', () => {
    const root = renderCenter(LIVELLO_2)
    expect(choiceIds(root)).toEqual(choiceIds(renderCard(LIVELLO_2)))
    expect(choiceText(root, 'always')).toBe('Consenti sempre a Competitoor')
    expect(choiceText(root, 'always-all')).toBe('Consenti sempre a tutti i bot')
    expect(clickChoice(() => renderCenter(LIVELLO_2), 'approval-choice-always-all')).toBe(true)
    expect(lastResolve()).toEqual(['a-bot', 'ap-1', 'allow', 'always', 'center', 'all'])
  })

  it('mdfind: la voce spenta col motivo, come in chat', () => {
    const root = renderCenter(MDFIND)
    const voce = byTestid(root, 'approval-choice-always')[0]!
    expect(spenta(voce)).toBe(true)
    expect(textOf(voce)).toContain('mdfind usa un servizio del Mac: si concede una volta per volta.')
  })
})

// ---- 4. Impostazioni › Approvazioni (CM-C) ----

describe('fase comandi-mac: Impostazioni › Approvazioni mostra le concessioni di comando_mac', () => {
  it('il nome leggibile: «Comando sul Mac: <comando>», il tipo «comando»', () => {
    expect(grantDisplayName({ tool: 'comando_mac', target: 'git', scope: null }, 'it')).toBe('Comando sul Mac: git')
    expect(grantKindOf('comando_mac')).toBe('comando')
  })

  it('la concessione di tutti i bot (agentId NULL) sta sotto «Tutti i bot», col nome leggibile e senza il nome tecnico', () => {
    const root = renderPage([
      { id: 1, tool: 'comando_mac', target: 'git', createdAt: 1, agentId: 'bot-a' },
      { id: 2, tool: 'comando_mac', target: 'find', createdAt: 2, agentId: null }
    ])
    expect(byTestid(root, 'grants-bot-all')).toHaveLength(1)
    const tutti = byTestid(root, 'grants-bot-group').filter((g) => byTestid(g, 'grants-bot-all').length > 0)[0]!
    expect(textOf(tutti)).toContain('Tutti i bot')
    expect(textOf(tutti)).toContain('Comando sul Mac: find')
    // la parola in monospazio è il comando, mai «comando_mac · find»
    expect(findAll(tutti, (n) => n.tag === 'code').map(textOf)).toEqual(['find'])
    expect(textOf(root)).not.toContain('comando_mac')
  })
})
