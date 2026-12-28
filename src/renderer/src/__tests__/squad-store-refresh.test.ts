// C3 (fase squadra-correzioni): il refresh della squadra è COALESCENTE —
// 50 eventi groups/agents in 100 ms producono UNA chiamata per tipo di RPC
// (niente RPC per ogni singolo evento che martella il daemon) e NESSUN set
// quando il dato tornato è identico (React non ri-renderizza la timeline a
// vuoto). L'evento che porta un dato NUOVO aggiorna lo store una volta sola.
import './render-helper-install'
import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest'
import { callsOf, stubApiMethod } from './render-helper-install'
import type { Agent, GroupInfo, GroupMessageInfo, SandbotEvent } from '../../../shared/types'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const AGENTS: Agent[] = [
  { id: 'a1', name: 'Treni', createdAt: 1 } as unknown as Agent,
  { id: 'a2', name: 'Turismo', createdAt: 2 } as unknown as Agent
]
const GROUPS: GroupInfo[] = [
  { id: 7, name: 'Weekend Torino', description: '', createdAt: 3 } as unknown as GroupInfo
]
const MSGS: GroupMessageInfo[] = [
  { id: 1, groupId: 7, authorKind: 'user', authorId: null, authorName: 'Fabio', text: 'ciao', createdAt: 10 } as unknown as GroupMessageInfo
]
const CARDS = [
  { id: 1, agentId: 'a1', agentName: 'Treni', approvalId: 'ap1', tool: 'write-file', phrase: 'scrive', status: 'allowed', pending: false, fixed: false, when: 12 }
]
const OVERVIEW = {
  members: [{ agentId: 'a1', name: 'Treni', state: 'lavora' as const, role: '', coordinator: false, pagesRead: 1, filesWritten: 0, subagents: 0 }],
  produced: []
}
const PENDING = { pending: [], activity: [], reviewerPassed: [] }

describe('C3: il refresh della squadra coalesce gli eventi', () => {
  beforeEach(async () => {
    stubApiMethod('listAgents', () => AGENTS)
    stubApiMethod('listProviders', () => [])
    stubApiMethod('getPermissions', () => ({}))
    stubApiMethod('settingsGet', (...args: unknown[]) => args[1])
    stubApiMethod('getEntries', () => [])
    stubApiMethod('onboardingState', () => ({ needed: false, state: null, sequence: ['welcome', 'model', 'approvals', 'chat'], modelReady: true, guideOpen: false }))
    stubApiMethod('listGroups', () => GROUPS)
    stubApiMethod('groupMessages', () => MSGS)
    stubApiMethod('groupApprovalCards', () => CARDS)
    stubApiMethod('groupOverview', () => OVERVIEW)
    stubApiMethod('groupPendingApprovals', () => PENDING)
    const { useStore } = await import('../store')
    await useStore.getState().init()
  })

  it('a window that opens reads the requests already waiting, before any news arrives', async () => {
    await sleep(50)
    expect(callsOf('approvalsPendingAll').length).toBeGreaterThan(0)
  })

  it('a bot that changes status refreshes the open team, and only when one is open', async () => {
    const { useStore } = await import('../store')
    const onEvent = callsOf('onEvent')[0]!.args[0] as (e: SandbotEvent) => void
    const after = async (openGroupId: number | null) => {
      await sleep(500)
      useStore.setState({ openGroupId })
      const before = callsOf('groupOverview').length
      onEvent({ type: 'status', agentId: 'a1', status: 'running' })
      await sleep(500)
      return callsOf('groupOverview').length - before
    }
    expect(await after(null)).toBe(0)
    expect(await after(7)).toBe(1)
  })

  it('50 eventi groups/agents in 100 ms → UNA chiamata per tipo di RPC e NESSUN set a dato identico', async () => {
    const { useStore } = await import('../store')
    // la squadra è aperta: openGroup carica subito e il suo refresh coalescente
    // (debounce) si esaurisce PRIMA della tempesta, così il conteggio è pulito
    useStore.getState().openGroup(7)
    await sleep(500)
    const onEvent = callsOf('onEvent')[0]!.args[0] as (e: SandbotEvent) => void
    const before = {
      groups: callsOf('listGroups').length,
      msgs: callsOf('groupMessages').length,
      cards: callsOf('groupApprovalCards').length,
      overview: callsOf('groupOverview').length,
      pending: callsOf('groupPendingApprovals').length,
      agents: callsOf('listAgents').length
    }
    let sets = 0
    const unsub = useStore.subscribe(() => { sets++ })
    try {
      // la tempesta: 25 + 25 eventi in ~100 ms (3–4 bot che lavorano)
      for (let i = 0; i < 25; i++) onEvent({ type: 'groups' })
      for (let i = 0; i < 25; i++) onEvent({ type: 'agents' })
      await sleep(100)
      // il debounce trailing scade ed è passata UNA passata sola
      await sleep(600)
      expect(callsOf('listGroups').length - before.groups).toBe(1)
      expect(callsOf('groupMessages').length - before.msgs).toBe(1)
      expect(callsOf('groupApprovalCards').length - before.cards).toBe(1)
      expect(callsOf('groupOverview').length - before.overview).toBe(1)
      expect(callsOf('groupPendingApprovals').length - before.pending).toBe(1)
      expect(callsOf('listAgents').length - before.agents).toBe(1)
      // il dato è IDENTICO: nessun set, la timeline non si ri-renderizza
      expect(sets).toBe(0)
      expect(useStore.getState().groupMessages).toEqual(MSGS)
    } finally {
      unsub()
    }
  })

  it('quando il dato CAMBIA, la passata aggiorna lo store UNA volta sola', async () => {
    const { useStore } = await import('../store')
    useStore.getState().openGroup(7)
    await sleep(500)
    const onEvent = callsOf('onEvent')[0]!.args[0] as (e: SandbotEvent) => void
    const before = callsOf('groupMessages').length
    const NEW_MSGS = [...MSGS, { id: 2, groupId: 7, authorKind: 'relay', authorId: 'a1', authorName: 'Treni', text: 'pronto', createdAt: 20 } as unknown as GroupMessageInfo]
    stubApiMethod('groupMessages', () => NEW_MSGS)
    let sets = 0
    const unsub = useStore.subscribe(() => { sets++ })
    try {
      onEvent({ type: 'groups' })
      onEvent({ type: 'agents' })
      onEvent({ type: 'groups' })
      await sleep(700)
      expect(callsOf('groupMessages').length - before).toBe(1)
      expect(useStore.getState().groupMessages).toEqual(NEW_MSGS)
      expect(sets).toBeGreaterThan(0)
    } finally {
      unsub()
    }
  })
})

// A5 (fase centro-autorizzazioni): la correzione dell'acceleratore di C3 —
// il MessageChannel che si rimandava un messaggio da solo finché non
// passavano 200 ms era un giro continuo di task che tiene occupata la CPU a
// ogni raffica (batteria). Via: UN solo setTimeout per il trailing a
// finestra visibile; refresh immediato su visibilitychange → visible (e su
// focus). Una finestra coperta può restare indietro (i timer sono
// strozzati), ma appena l'utente la guarda è aggiornata subito.
describe('A5: niente canale che si rimanda messaggi; visibile → UNA passata', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('una raffica NON manda NESSUN messaggio su un MessageChannel (il canale non c’è più)', async () => {
    const { useStore } = await import('../store')
    const portPost = vi.spyOn(MessagePort.prototype, 'postMessage')
    useStore.getState().openGroup(7)
    await sleep(500)
    const onEvent = callsOf('onEvent')[0]!.args[0] as (e: SandbotEvent) => void
    portPost.mockClear()
    for (let i = 0; i < 25; i++) onEvent({ type: 'groups' })
    for (let i = 0; i < 25; i++) onEvent({ type: 'agents' })
    await sleep(700)
    expect(portPost).not.toHaveBeenCalled()
    // e la passata è arrivata comunque (via maestra + UN setTimeout)
    expect(callsOf('listGroups').length).toBeGreaterThan(0)
  })

  it('dopo visibilitychange → visible parte UNA passata immediata', async () => {
    const { useStore, squadWindowBecameVisible } = await import('../store')
    useStore.getState().openGroup(7)
    await sleep(500)
    const onEvent = callsOf('onEvent')[0]!.args[0] as (e: SandbotEvent) => void
    // una raffica apre la finestra di debouncing...
    for (let i = 0; i < 10; i++) onEvent({ type: 'groups' })
    await sleep(30)
    const before = callsOf('listGroups').length
    // ...e la pagina torna visibile SUBITO, prima dei 200 ms
    squadWindowBecameVisible()
    await sleep(80)
    expect(callsOf('listGroups').length - before).toBe(1)
    // e NESSUN'altra passata dopo (il trailing si è esaurito lì)
    await sleep(600)
    expect(callsOf('listGroups').length - before).toBe(1)
  })

  it('accepts only a post belonging to the requested group', async () => {
    const { useStore } = await import('../store')
    const { openGroup } = useStore.getState()
    openGroup(7, 1)
    await sleep(0)
    expect(useStore.getState().messageJump).toEqual({ group: 7, post: 1, state: 'ready' })
    openGroup(8, 1)
    await sleep(0)
    expect(useStore.getState().messageJump?.state).toBe('missing')
    openGroup(null)
  })

  it('resolves empty, absent and failed lookups without retrying on later refreshes', async () => {
    const { useStore } = await import('../store')
    const { openGroup, refreshGroupMessages } = useStore.getState()
    for (const [result, state] of [[[], 'missing'], [MSGS, 'missing'], [null, 'failed']] as const) {
      stubApiMethod('groupMessages', () => result ?? Promise.reject(new Error('offline')))
      openGroup(7, 42)
      await sleep(0)
      expect(useStore.getState().messageJump?.state).toBe(state)
      stubApiMethod('groupMessages', () => [{ ...MSGS[0], id: 42 }])
      refreshGroupMessages(7)
      await sleep(0)
      expect(useStore.getState().messageJump?.state).toBe(state)
    }
    openGroup(null)
  })

  it('ignores a stale jump even after leaving and returning to the same team', async () => {
    const { useStore } = await import('../store')
    const { openGroup } = useStore.getState()
    let release!: () => void
    const late = new Promise<void>(resolve => { release = resolve })
    stubApiMethod('groupMessages', async () => { await late; return MSGS })
    openGroup(7, 1)
    openGroup(8)
    expect(useStore.getState().messageJump).toBeUndefined()
    stubApiMethod('groupMessages', () => [{ ...MSGS[0], id: 9 }])
    openGroup(7, 9)
    await sleep(0)
    release()
    await sleep(0)
    expect(useStore.getState().messageJump).toEqual({ group: 7, post: 9, state: 'ready' })
    expect(useStore.getState().groupMessages.map(m => m.id)).toEqual([9])
    openGroup(null)
  })

  it('discards late cards and map data when leaving a team', async () => {
    const { useStore } = await import('../store')
    const { openGroup } = useStore.getState()
    let release!: () => void
    const late = new Promise<void>(resolve => { release = resolve })
    stubApiMethod('groupOverview', async () => { await late; return OVERVIEW })
    stubApiMethod('groupApprovalCards', async () => { await late; return CARDS })
    stubApiMethod('groupPendingApprovals', async () => { await late; return { ...PENDING, pending: CARDS } })
    openGroup(7)
    useStore.getState()._squadRefreshPass(true)
    openGroup(null)
    release()
    await sleep(0)
    expect(useStore.getState().groupCards).toEqual([])
    expect(useStore.getState().groupPending).toEqual([])
    expect(useStore.getState().groupOverview).toEqual({ members: [], produced: [] })
  })
})
