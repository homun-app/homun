import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll } from './render-helper'
import { callsOf, stubApiMethod } from './render-helper-install'
import type { ApprovalsCenterRow } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => ({}) as never)

// le props degli elementi resi (per «cliccare»: l'HTML statico non porta gli handler)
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

/** rende e clicca il bottone col testid (o col testo) cercato */
const clickRendered = (renderFn: () => unknown, match: (props: Record<string, unknown>) => boolean): boolean => {
  capture.els.length = 0
  renderFn()
  const el = capture.els.find((e) => e.type === 'button' && match(e.props))
  if (!el || typeof el.props.onClick !== 'function') return false
  ;(el.props.onClick as () => void)()
  return true
}

const { ApprovalsCenter } = await import('../components/ApprovalsCenter')
const { useStore } = await import('../store')
const { REGISTRO_FILTERS } = await import('../lib/approvals-center')
const { decisionRows, decisionName, decisionSign, decisionWho } = await import('../lib/decisions')
const { grantDisplayName } = await import('../lib/approval-app')

/** una riga del registro come arriva da approvals:log (Partial sul ritorno) */
const logRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'decision',
  key: 'ap-1',
  approvalId: 'ap-1',
  agentId: 'a-solleciti',
  botName: 'Solleciti',
  phrase: 'Mandare il sollecito a Rossi Srl.',
  tool: 'draft_external',
  decision: 'allow',
  mode: 'always',
  via: 'chat',
  allowedBy: null,
  at: Date.now() - 3_600_000,
  legacy: false,
  ...over
})
const ROWS = (now = Date.now()): Array<Record<string, unknown>> => [
  logRow({ at: now - 3_600_000 }),
  logRow({ key: 'ap-2', approvalId: 'ap-2', agentId: 'a-archivio', botName: 'Archivio', phrase: 'Cliccare «Verifica».', tool: 'browser_click', decision: 'deny', mode: 'once', via: 'center', at: now - 7_200_000 }),
  logRow({ key: 'ap-3', approvalId: 'ap-3', agentId: 'a-turismo', botName: 'Turismo', phrase: 'Compilare il modulo.', decision: 'expired', mode: null, via: 'expired', at: now - 108_000_000 }),
  logRow({ kind: 'auto', key: 'auto-write-file', approvalId: null, agentId: 'a-ricerche', botName: 'Ricerche', phrase: 'write-file', tool: 'write-file', decision: 'auto', mode: null, via: null, allowedBy: 'grant 12', at: now - 200_000 }),
  logRow({ key: 'ap-vecchia', approvalId: 'ap-vecchia', agentId: 'a-vecchio', botName: 'Vecchio', phrase: 'Clic vecchio.', decision: null, mode: null, via: null, legacy: true, at: 1_000 })
]

const grant = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 7, tool: 'run-command', target: 'git status', createdAt: Date.now() - 86_400_000, scope: null, expiresAt: null, agentId: null, ...over
})

function renderCenter(patch: Record<string, unknown> = {}, registroInitial?: { log?: unknown[]; grants?: unknown[]; cards?: Record<number, unknown> }): ReturnType<typeof parseHtml> {
  setStoreStateForRender(useStore, {
    approvalsAll: [] as ApprovalsCenterRow[],
    approvalsSnoozed: {},
    approvalsOpen: true,
    approvalsView: 'richieste',
    approvalsFocusId: null,
    approvalsBannerCollapsed: false,
    groups: [],
    agents: [],
    entries: [],
    activeId: 'a-bot',
    openGroupId: null,
    
    openLibraryId: null,
    approvalsQueueOpen: false,
    ...patch
  })
  const props = registroInitial ? ({ registroInitial } as never) : undefined
  return parseHtml(renderHtml(createElement(ApprovalsCenter, props)))
}

beforeEach(() => {
  useStore.setState({ approvalsAll: [], approvalsOpen: false, approvalsView: 'richieste' })
  stubApiMethod('approvalsLog', () => ROWS())
  stubApiMethod('grantsList', () => [
    grant(),
    grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })
  ])
})

// ---- the pure part ----

const plain = (r: { tool: string }): string => r.tool
const keys = (rows: unknown[], filter: (typeof REGISTRO_FILTERS)[number]['id'] | 'all' = 'all'): string[] => decisionRows(rows as never[], filter, plain).map((r) => r.key)
const words = (m: unknown): string => typeof m === 'string' ? m : (m as { message: string }).message

describe('Already decided: the rows', () => {
  it('each outcome keeps its own rows, the last one first', () => {
    expect(keys(ROWS())[0]).toBe('auto-write-file')
    const revoked = logRow({ kind: 'revocation', key: 'revoked', decision: 'revoked', via: null, tool: 'site' })
    const of = Object.fromEntries(REGISTRO_FILTERS.map((f) => [f.id, keys([...ROWS(), revoked], f.id)]))
    expect(of).toEqual({ approve: ['ap-1'], deny: ['ap-2'], expired: ['ap-3'], auto: ['auto-write-file'], revoked: ['revoked'] })
  })

  it('the same thing gone through by itself is one row a day; what you decided is never put together', () => {
    const noon = new Date().setHours(12, 0, 0, 0)
    const auto = (i: number, over = {}): Record<string, unknown> => logRow({ kind: 'auto', key: `a${i}`, tool: 'browser_open', decision: 'auto', via: null, allowedBy: 'grant 1', at: noon - i * 60_000, ...over })
    const rows = decisionRows([auto(0), auto(1), auto(2, { allowedBy: 'grant 2' }), auto(3), auto(3 + 24 * 60)] as never[], 'all', plain)
    expect(rows.map((r) => [r.key, r.times.length])).toEqual([['a0', 2], ['a2', 1], ['a3', 1], [`a${3 + 24 * 60}`, 1]])
    expect(keys([logRow({ key: 'x', at: noon }), logRow({ key: 'y', at: noon - 1 })])).toEqual(['x', 'y'])
  })

  it('what went through by itself says who let it through', () => {
    expect(['grant 1', 'rule run-command', 'rules', 'review', 'mode'].map((allowedBy) => words(decisionWho(logRow({ kind: 'auto', decision: 'auto', allowedBy }) as never)))).toEqual([
      'Da sola, con un tuo permesso', 'Da sola, per una tua regola', 'Da sola, per una tua regola', 'Da sola, controllata dal revisore', 'Da sola, hai scelto di non farti chiedere'
    ])
  })

  it('a draft tells your yes from what the service did with it', () => {
    const at = new Date().setHours(10, 0, 0, 0)
    const log = ['manual', 'rule', 'request', 'unknown'].map((basis, i) => logRow({
      key: `draft-${i}`, kind: 'draft', via: null, decision: null, at: at - i,
      draft: { entryId: 20 + i, requestRoot: 8, basis, confirmedAt: null, outcome: ['uncertain', 'confirmed', 'refused', 'uncertain'][i], settledAt: null }
    }))
    expect(keys(log, 'auto')).toEqual(['draft-1', 'draft-2'])
    expect(keys(log, 'approve')).toEqual(['draft-0'])
    expect(decisionRows(log as never[], 'all', plain).map((r) => [decisionSign(r), words(decisionWho(r))])).toEqual([
      ['unsure', 'Consentita da te, il servizio non ha confermato'],
      ['alone', 'Da sola, per una tua regola'],
      ['failed', 'Da sola, il servizio l’ha rifiutata'],
      ['unsure', 'Non so chi l’ha consentita']
    ])
  })

  it('the card in the chat says whom and where; without it only the kind of thing is said', () => {
    const name = (row: Record<string, unknown>, card?: unknown): string | null => { const n = decisionName(row as never, card as never, 'it'); return n === null ? null : words(n) }
    const mail = { category: 'invio', about: { target: '', message: { channel: 'email', to: 'info@verdi.example' } } }
    expect(name(logRow(), mail)).toMatch(/^Inviare un’e-mail a /)
    expect(name(logRow())).toBe('Inviare un messaggio')
    expect(name(logRow({ tool: 'comando_mac', phrase: 'Aprire Numbers.' }))).toBeNull()
    expect(name(logRow({ kind: 'revocation', tool: 'site' }))).toBe('Permesso tolto per un sito')
  })
})

// ---- the page ----

const rowsOf = (tree: ReturnType<typeof parseHtml>): string[] => findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-registro-row').map(textOf)

describe('Already decided and Permissions in the page', () => {
  it('each row says what, who and how it went, under its day; the old ones say they are old', () => {
    const tree = renderCenter({ approvalsView: 'registro' }, { log: ROWS(), grants: [] })
    const rows = rowsOf(tree)
    expect(rows).toHaveLength(ROWS().length)
    expect(rows[0]).toContain('Ricerche · Da sola, con un tuo permesso')
    expect(rows[1]).toContain('Solleciti · Consentita da te, sempre')
    expect(rows[2]).toContain('Cliccare «Verifica».')
    expect(rows[2]).toContain('Archivio · Rifiutata da te')
    expect(rows[3]).toContain('Turismo · Scaduta, non eseguita')
    expect(rows[4]).toContain('Vecchio · Decisa prima che si tenesse il registro')
    expect(findAll(tree, (n) => ['approvals-bots', 'approvals-filters'].includes(n.attrs['data-testid'] ?? ''))).toHaveLength(2)
  })

  it('a removed permission of every bot is not put on one of them', () => {
    const log = [logRow({ kind: 'revocation', key: 'revoked', decision: 'revoked', via: null, agentId: '', botName: '', tool: 'read' })]
    expect(rowsOf(renderCenter({ approvalsView: 'registro' }, { log, grants: [] }))[0]).toContain('Tutti i bot · La volta dopo torna a chiedere')
  })

  it('senza richieste in attesa permette ancora di riprendere le scadute recenti', () => {
    const resume = { entryId: 7, what: 'ls ~/Ordini' }
    const log = [logRow({ decision: 'expired', via: 'expired', tool: 'run-command', resume })]
    const tree = renderCenter({}, { log, grants: [] })
    expect(textOf(tree)).toContain('Scadute senza risposta')
    expect(textOf(tree)).toContain(resume.what)
    expect(textOf(tree)).not.toContain('Niente da approvare')
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'approval-resume')).toHaveLength(1)
  })

  const GRANTS = (): Array<Record<string, unknown>> => [grant(), grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })]

  it('the permissions stand by bot, those of every bot last, and «Togli» takes away that one', () => {
    const page = (): ReturnType<typeof parseHtml> => renderCenter({ approvalsView: 'permessi', agents: [{ id: 'a-bot', name: 'Ricerche' }] }, { log: [], grants: GRANTS() })
    const groups = findAll(page(), (n) => n.attrs['data-testid'] === 'permissions-group').map(textOf)
    expect(grantDisplayName({ tool: 'mcp__notion__*', target: '*', scope: 'readOnly' }, 'it')).toBe('Letture di notion')
    expect(groups[0]).toMatch(/Ricerche.*Letture di notion/)
    expect(groups[1]).toMatch(/Tutti i bot.*git status/)
    expect(clickRendered(page, (props) => props['data-testid'] === 'grant-revoke')).toBe(true)
    expect(callsOf('grantRevoke').slice(-1)[0]!.args).toEqual([8])
  })

  it('a permission for a site says since when, or for how long still', () => {
    const since = new Date(new Date().getFullYear(), 0, 22, 10).getTime()
    const site = (over: Record<string, unknown>): string => textOf(renderCenter({ approvalsView: 'permessi' }, { log: [], grants: [grant({ tool: 'use-app', target: 'url:rossi.example', createdAt: since, ...over })] }))
    expect(site({})).toContain('Aprire rossi.example')
    expect(site({})).toMatch(/Dal 22 gennaio|Da ieri|Da oggi/)
    expect(site({ expiresAt: Date.now() + 5.5 * 60_000 })).toContain('Ancora per 6 minuti')
  })

  it('only a command of the Mac says whether it also holds in routines', () => {
    const switches = (g: Record<string, unknown>): number => findAll(renderCenter({ approvalsView: 'permessi' }, { log: [], grants: [grant(g)] }), (n) => n.attrs.role === 'switch').length
    expect(switches({ tool: 'comando_mac', target: 'git', routines: 1 })).toBe(1)
    expect(switches({ tool: 'comando_mac', target: 'git' })).toBe(0)
    expect(switches({ routines: 1 })).toBe(0)
  })

  it('empty places say what will be there', () => {
    expect(textOf(renderCenter({ approvalsView: 'registro' }, { log: [], grants: [] }))).toContain('Ancora nessuna decisione')
    expect(textOf(renderCenter({ approvalsView: 'permessi' }, { log: [], grants: [] }))).toContain('Nessun permesso fisso')
  })
})
