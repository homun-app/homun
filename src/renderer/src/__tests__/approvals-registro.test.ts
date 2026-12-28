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
const { registroModel, registroWhen, REGISTRO_FILTERS } = await import('../lib/approvals-center')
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
  logRow({ key: 'ap-2', approvalId: 'ap-2', agentId: 'a-archivio', botName: 'Archivio', phrase: 'Cliccare «Verifica».', decision: 'deny', mode: 'once', via: 'center', at: now - 7_200_000 }),
  logRow({ key: 'ap-3', approvalId: 'ap-3', agentId: 'a-turismo', botName: 'Turismo', phrase: 'Compilare il modulo.', decision: 'expired', mode: null, via: 'expired', at: now - 108_000_000 }),
  logRow({ kind: 'auto', key: 'auto-write-file', approvalId: null, agentId: 'a-ricerche', botName: 'Ricerche', phrase: 'write-file', tool: 'write-file', decision: 'auto', mode: null, via: null, allowedBy: 'grant 12', at: now - 200_000 }),
  logRow({ key: 'ap-vecchia', approvalId: 'ap-vecchia', agentId: 'a-vecchio', botName: 'Vecchio', phrase: 'Clic vecchio.', decision: null, mode: null, via: null, legacy: true, at: 1_000 })
]

const grant = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 7, tool: 'run-command', target: 'git status', createdAt: Date.now() - 86_400_000, scope: null, expiresAt: null, agentId: null, ...over
})

function renderCenter(patch: Record<string, unknown> = {}, registroInitial?: { log?: unknown[]; grants?: unknown[] }): ReturnType<typeof parseHtml> {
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
    activityOpen: false,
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

// ---- il modello puro del registro ----

describe('A2: il modello del registro (registroModel, pura)', () => {
  it('i filtri: Approvate / Rifiutate / Scadute / Passate da sole — ciascuno conta le sue righe', () => {
    expect(REGISTRO_FILTERS.map((f) => f.id)).toEqual(['approve', 'deny', 'expired', 'auto'])
    const rows = ROWS() as never[]
    for (const f of REGISTRO_FILTERS) {
      const filtered = registroModel(rows, f.id)
      const want = f.id === 'approve' ? ['ap-1'] : f.id === 'deny' ? ['ap-2'] : f.id === 'expired' ? ['ap-3'] : ['auto-write-file']
      expect(filtered.map((r) => r.key), f.id).toEqual(want)
    }
  })

  it('Quando mostra l’ora di oggi, Ieri e la data in ordine decrescente', () => {
    const now = new Date(2026, 11, 16, 12).getTime()
    const rows = registroModel(ROWS(now) as never[])
    expect(rows[0]!.key).toBe('auto-write-file')
    expect(rows.map((r) => {
      const when = registroWhen(r, now, 'it')
      return typeof when === 'string' ? when : when.message
    })).toEqual(['11:56', '11:00', '10:00', 'Ieri', new Date(1000).toLocaleDateString('it-IT')])
  })

  it('keeps the previous calendar date just after midnight, including a short Sunday', () => {
    for (const month of [2, 11]) {
      const now = new Date(2026, month, month === 2 ? 30 : 16, 0, 1).getTime()
      const rows = registroModel(ROWS(now) as never[])
      expect(rows[0]!.key).toBe('auto-write-file')
      expect(registroWhen(rows[0]!, now, 'it')).toMatchObject({ message: 'Ieri' })
    }
  })
})

// ---- il render del segmento ----

describe('A2: il segmento Registro nel centro', () => {
  it('le due schede «Richieste» e «Registro»', () => {
    const text = textOf(renderCenter({ approvalsView: 'registro' }))
    expect(text).toContain('Richieste, 0')
    expect(text).toContain('Registro')
  })

  it('la vista Registro: con frase, bot, scelta, da dove e quando; i filtri; la riga vecchia', () => {
    const tree = renderCenter({ approvalsView: 'registro' }, { log: ROWS(), grants: [grant(), grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })] })
    const text = textOf(tree)
    // where it came from is read over «Chi ha deciso»
    const over = findAll(tree, (n) => n.tag === 'span' && !!n.attrs.title).map((n) => n.attrs.title)
    expect(text).toContain('Mandare il sollecito a Rossi Srl.')
    expect(text).toContain('Consentito sempre')
    expect(over).toContain('dalla chat')
    expect(text).toContain('Rifiutato')
    expect(over).toContain('dal centro')
    expect(text).toContain('Scaduta, non eseguita')
    expect(text).toContain('decisione precedente al registro')
    expect(text).toContain('Approvate')
    expect(text).toContain('Rifiutate')
    expect(text).toContain('Scadute')
    expect(text).toContain('Passate da sole')
  })

  it('la «passata da sola» compare con la grant che l\'ha coperta', () => {
    const tree = renderCenter({ approvalsView: 'registro' }, { log: ROWS(), grants: [grant(), grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })] })
    const text = textOf(tree)
    // where it came from is read over «Chi ha deciso»
    const over = findAll(tree, (n) => n.tag === 'span' && !!n.attrs.title).map((n) => n.attrs.title)
    expect(text).toContain('Scrittura di file')
    expect(over).toContain('grant 12')
  })

  it('distingue il consenso per la bozza dall’esito del servizio e non attribuisce una revoca a un bot', () => {
    const at = new Date().setHours(10, 0, 0, 0)
    const log = ['manual', 'rule', 'request', 'unknown'].map((basis, i) => logRow({
      key: `draft-${i}`, kind: 'draft', via: null, decision: null, at: at - i,
      draft: { entryId: 20 + i, requestRoot: 8, basis, confirmedAt: i === 0 ? at - 60000 : null,
        outcome: ['uncertain', 'confirmed', 'refused', 'uncertain'][i], settledAt: i === 1 ? at + 60000 : null }
    }))
    expect(registroModel(log as never[], 'auto').map((r) => r.key)).toEqual(['draft-1', 'draft-2'])
    expect(registroModel(log as never[], 'approve').map((r) => r.key)).toEqual(['draft-0'])
    log.push(logRow({ kind: 'revocation', key: 'revoked', decision: 'revoked', via: null, agentId: '', tool: 'read', at: at - 4 }))
    const tree = renderCenter({ approvalsView: 'registro' }, { log, grants: [] })
    const rows = findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-registro-row').map((r) => r.children.map(textOf))
    expect(rows[0]).toEqual(['10:00Tentativo', 'Solleciti', 'Bozza #20 · Richiesta #8Solleciti · Tu · Consenso manuale · 09:59', 'TuConsenso manuale · 09:59', 'Esito incerto'])
    expect(rows[1]!.slice(3)).toEqual(['Automatica da regola', 'Confermato dal servizio10:01'])
    expect(rows[2]!.slice(3)).toEqual(['Automatica da richiesta', 'Rifiutato dal servizio'])
    expect(rows[3]!.slice(3)).toEqual(['Origine del consenso ignota', 'Esito incerto'])
    expect(rows[4]!.slice(1)).toEqual(['Tutti i bot', 'Sola letturaTutti i bot · Non registrato', 'Non registrato', 'Consenso revocato'])
  })

  it('senza richieste in attesa permette ancora di riprendere le scadute recenti', () => {
    const resume = { entryId: 7, what: 'ls ~/Ordini' }
    const log = [logRow({ decision: 'expired', via: 'expired', tool: 'run-command', resume })]
    const tree = renderCenter({}, { log, grants: [] })
    expect(textOf(tree)).toContain('Scadute senza risposta')
    expect(textOf(tree)).toContain(resume.what)
    expect(textOf(tree)).not.toContain('Niente da approvare')
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'approval-resume')).toHaveLength(1)
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-tab-registro')).toHaveLength(1)
  })

  it('un consenso per un sito mostra a chi si applica, da quando e quando scade', () => {
    const since = new Date(new Date().getFullYear(), 11, 22, 10)
    const grants = [grant({ tool: 'use-app', target: 'url:rossi.example', agentId: 'a-bot',
      createdAt: since.getTime(), expiresAt: since.getTime() + 600000 })]
    const tree = renderCenter({ approvalsView: 'registro', agents: [{ id: 'a-bot', name: 'Ricerche' }] }, { log: [], grants })
    expect(textOf(tree)).toContain('Ricerche può aprire rossi.exampleDal 22 dicembre · scade alle 10:10')
  })

  it('«Guarda il registro» apre il Registro, NON Attività', () => {
    expect(clickRendered(() => renderCenter(), (props) => (props['data-testid'] ?? '') === 'approvals-open-registro')).toBe(true)
    expect(useStore.getState().activityOpen).toBe(false)
    expect(useStore.getState().approvalsView).toBe('registro')
    expect(useStore.getState().approvalsOpen).toBe(true)
    expect(textOf(renderCenter({ approvalsView: 'registro' }, { log: ROWS(), grants: [grant(), grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })] }))).toContain('decisione precedente al registro')
  })

  it('«Consentiti sempre»: le grant attive con Revoca (il click chiama la grants:revoke di oggi)', () => {
    const tree = renderCenter({ approvalsView: 'registro' }, { log: ROWS(), grants: [grant(), grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })] })
    const text = textOf(tree)
    expect(text).toContain('Consentiti sempre')
    expect(text).toContain('git status')
    expect(grantDisplayName({ tool: 'mcp__notion__*', target: '*', scope: 'readOnly' }, 'it')).toBe('Letture di notion')
    expect(text).toContain('Letture di notion')
    expect(clickRendered(() => renderCenter({ approvalsView: 'registro' }, { log: ROWS(), grants: [grant(), grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })] }), (props) => (props['data-testid'] ?? '') === 'grant-revoke')).toBe(true)
    // il gruppo del bot viene prima, «Tutti i bot» ultimo (groupGrantsByBot): la prima Revoca è quella del bot
    expect(callsOf('grantRevoke').slice(-1)[0]!.args).toEqual([8])
  })
})
