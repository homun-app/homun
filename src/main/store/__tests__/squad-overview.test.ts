// Q5 (fase squadra): il pannello del team — RPC groups:overview. Stati che
// cambiano con gli eventi (un membro con una card in attesa = «aspetta te»),
// contatori (pagine lette, file scritti, sottoagenti), ruolo, e «Prodotto
// dalla squadra» (i documenti creati nei turni della squadra).
import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import * as store from '../db'
import { createGroup, squadOverviewForGroup, addGroupMessage, finishGroupTurn, registerPlannedTurn } from '../groups'
import { claimDueJobs, enqueueJob, type JobKind } from '../jobs'
import { teamWork } from '../../../shared/work-cost'
import { TEST_TMP_BASE } from '../../../test-tmp'

let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-squad-overview-'))
  store.setDataDir(dir)
  store.db()
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  for (const t of ['entries', 'agents', 'groups', 'group_members', 'group_messages', 'group_turns', 'jobs']) {
    store.db().exec(`DELETE FROM ${t}`)
  }
})

/** Il bot è al lavoro su questo job, come lo tiene il worker. */
function busy(agentId: string, kind: JobKind, payload: Record<string, unknown>, status: 'thinking' | 'running' | 'paused-for-approval' = 'thinking') {
  enqueueJob(store.db(), { agentId, kind, payload, runAt: 1, now: 1 })
  claimDueJobs(store.db(), 2, 60_000)
  store.updateAgent(agentId, { status })
}

describe('Q5: squadOverviewForGroup — gli stati', () => {
  it('un membro con una card IN ATTESA = «aspetta te»; chi lavora = «lavora»; il coordinatore fermo = «coordina»', () => {
    const capo = store.createAgent('Capo', 'Unisce i file e controlla i conti')
    const treni = store.createAgent('Treni', 'Orari e prezzi A/R')
    const alloggio = store.createAgent('Alloggio', 'Dormire')
    const g = createGroup('Weekend', '', capo.id, [treni.id, alloggio.id], capo.id)
    // Treni ha una card pendente
    store.appendEntry({ agentId: treni.id, kind: 'approval', role: 'system', content: 'x', meta: { approvalId: 'a1', tool: 'fill_credential', status: 'pending', squadId: g.id } })
    // Alloggio sta lavorando
    busy(alloggio.id, 'group-turn', { groupId: g.id, memberId: alloggio.id, nonce: 'n0', sourceMessageId: 1 })
    // Turismo nato e già finito: ultimo turno SENT → finito
    const turismo = store.createAgent('Turismo', 'Itinerari')
    store.db().prepare('INSERT INTO group_members(group_id, agent_id, joined_at) VALUES(?,?,?)').run(g.id, turismo.id, 1)
    registerPlannedTurn({ nonce: 'n1', groupId: g.id, memberId: turismo.id, sourceMessageId: 1 })
    finishGroupTurn('n1', 'SENT', 2)
    const ov = squadOverviewForGroup(g.id)
    const byName = Object.fromEntries(ov.members.map((m) => [m.name, m]))
    expect(byName['Capo']!.state).toBe('coordina')
    expect(byName['Treni']!.state).toBe('aspetta-te')
    expect(byName['Alloggio']!.state).toBe('lavora')
    expect(byName['Turismo']!.state).toBe('finito')
    // il ruolo è la descrizione del bot
    expect(byName['Capo']!.role).toBe('Unisce i file e controlla i conti')
  })

  it('ciò che un bot fa altrove non è uno stato di questa squadra: né la card di una chat privata né il lavoro di un\'altra', () => {
    const capo = store.createAgent('Capo due', '')
    const m = store.createAgent('Membro due', '')
    const qui = createGroup('Qui', '', capo.id, [m.id], capo.id)
    const la = createGroup('Altra', '', capo.id, [m.id], capo.id)
    const stateIn = (g: number, id: string) => squadOverviewForGroup(g).members.find((x) => x.agentId === id)!.state
    // un permesso chiesto nella chat privata, col turno fermo lì
    store.appendEntry({ agentId: m.id, kind: 'approval', role: 'system', content: 'x', meta: { approvalId: 'p1', tool: 'run-command', status: 'pending' } })
    expect(stateIn(qui.id, m.id)).toBe('fermo')
    busy(m.id, 'user-message', { text: 'ciao' }, 'paused-for-approval')
    expect(stateIn(qui.id, m.id)).toBe('altrove')
    // il coordinatore lavora per l'altra squadra
    busy(capo.id, 'group-turn', { groupId: la.id, memberId: capo.id, nonce: 'n9', sourceMessageId: 1 })
    expect(stateIn(qui.id, capo.id)).toBe('altrove')
    expect(stateIn(la.id, capo.id)).toBe('lavora')
  })

  it('un turno di questa squadra vale anche quando riparte da un comando finito, e in pausa «aspetta te»', () => {
    const capo = store.createAgent('Capo tre', '')
    const m = store.createAgent('Membro tre', '')
    const g = createGroup('Weekend', '', capo.id, [m.id], capo.id)
    const la = createGroup('Altra', '', capo.id, [m.id], capo.id)
    const states = () => [g, la].map((x) => squadOverviewForGroup(x.id).members.find((y) => y.agentId === m.id)!.state)
    busy(m.id, 'user-message', { text: 'fatto', initiator: 'SHELL_DONE', squadId: g.id }, 'running')
    expect(states()).toEqual(['lavora', 'altrove'])
    store.updateAgent(m.id, { status: 'paused-for-approval' })
    expect(states()).toEqual(['aspetta-te', 'altrove'])
  })

  it('a task and the return of the helpers are still work of the team that started them', () => {
    const capo = store.createAgent('Capo quattro', '')
    const t = store.createAgent('Task', '')
    const h = store.createAgent('Aiuti', '')
    const g = createGroup('Weekend', '', capo.id, [t.id, h.id], capo.id)
    busy(t.id, 'task-run', { taskId: 1, brief: 'x', workKey: teamWork(g.id, 1) })
    busy(h.id, 'user-message', { text: 'x', initiator: 'SUBAGENTS_DONE', workKey: teamWork(g.id, 1) })
    expect(squadOverviewForGroup(g.id).members.map((m) => m.state).sort()).toEqual(['coordina', 'lavora', 'lavora'])
  })

  it('a request of a helper makes its parent wait for the person', () => {
    const capo = store.createAgent('Capo cinque', '')
    const m = store.createAgent('Padre', '')
    const child = store.createAgent('Padre · x', '', { parentId: m.id })
    const g = createGroup('Weekend', '', capo.id, [m.id], capo.id)
    const state = () => squadOverviewForGroup(g.id).members.find((x) => x.agentId === m.id)!.state
    const ask = (approvalId: string, workKey: string) => store.appendEntry({ agentId: child.id, kind: 'approval', role: 'system', content: 'x', meta: { approvalId, tool: 'run-command', status: 'pending', workKey } })
    ask('h1', `3:${m.id}`)
    expect(state()).toBe('fermo')
    ask('h2', teamWork(g.id, 1))
    expect(state()).toBe('aspetta-te')
  })

  it('mission work, which leaves the general status alone, still shows; so does a specialist asking for another model', () => {
    const capo = store.createAgent('Capo sei', '')
    const m = store.createAgent('Specialista', '')
    const g = createGroup('Weekend', '', capo.id, [m.id], capo.id)
    const state = (id: string) => squadOverviewForGroup(g.id).members.find((x) => x.agentId === id)!.state
    store.db().prepare("INSERT INTO team_missions(root,group_id,coordinator,criteria,family,state) VALUES(900,?,?,'x',900,'open')").run(g.id, capo.id)
    busy(capo.id, 'mission-plan', { missionId: 900 })
    store.updateAgent(capo.id, { status: 'idle' })
    expect(state(capo.id)).toBe('lavora')
    store.db().prepare("INSERT INTO mission_delegations(root,member,message,expires,status) VALUES(900,?,1,1,'pending')").run(m.id)
    expect(state(m.id)).toBe('fermo')
    store.db().prepare("INSERT INTO mission_escalations(root,member,provider,model,reason,status,at) VALUES(900,?,'p','m','r','asked',1)").run(m.id)
    expect(state(m.id)).toBe('aspetta-te')
    store.db().exec('DELETE FROM team_missions')
  })

  it('senza consegne l\'ultimo turno è «fermo», e chi non ha turni pure', () => {
    const capo = store.createAgent('Capo fermo', '')
    const m = store.createAgent('Membro fermo', '')
    const g = createGroup('Weekend', '', capo.id, [m.id], capo.id)
    registerPlannedTurn({ nonce: 'n2', groupId: g.id, memberId: m.id, sourceMessageId: 1 })
    finishGroupTurn('n2', 'PASS', 2)
    const ov = squadOverviewForGroup(g.id)
    expect(ov.members.find((x) => x.name === 'Membro fermo')!.state).toBe('fermo')
    expect(ov.members.find((x) => x.name === 'Capo fermo')!.state).toBe('coordina')
  })
})

describe('Q5: i contatori e «Prodotto dalla squadra»', () => {
  it('pagine lette, file scritti e sottoagenti contano i turni della squadra (meta.squadId)', () => {
    const capo = store.createAgent('Capo conti', '')
    const t = store.createAgent('Treni conti', '')
    const g = createGroup('Weekend', '', capo.id, [t.id], capo.id)
    const tc = (name: string, squadId?: number) =>
      store.appendEntry({ agentId: t.id, kind: 'tool-call', role: 'assistant', content: name, meta: { name, ...(squadId !== undefined ? { squadId } : {}) } })
    tc('web_fetch', g.id)
    tc('web_fetch', g.id)
    tc('web_fetch', 999)
    tc('write-file', g.id)
    tc('write-file', g.id)
    tc('spawn_subagent', g.id)
    const ov = squadOverviewForGroup(g.id)
    const m = ov.members.find((x) => x.name === 'Treni conti')!
    expect(m.pagesRead).toBe(2)
    expect(m.filesWritten).toBe(2)
    expect(m.subagents).toBe(1)
  })

  it('«Prodotto dalla squadra»: le card artifact dei documenti (e i file condivisi)', () => {
    const capo = store.createAgent('Capo prod', '')
    const t = store.createAgent('Treni prod', '')
    const g = createGroup('Weekend', '', capo.id, [t.id], capo.id)
    addGroupMessage({ groupId: g.id, authorKind: 'artifact', authorId: capo.id, authorName: 'Capo prod', text: JSON.stringify({ kind: 'document', id: 'doc-1', title: 'Torino weekend — guida definitiva' }) })
    addGroupMessage({ groupId: g.id, authorKind: 'artifact', authorId: t.id, authorName: 'Treni prod', text: JSON.stringify({ kind: 'file', title: '01_treni.md', path: 'workspace/torino/01_treni.md' }) })
    addGroupMessage({ groupId: g.id, authorKind: 'agent', authorId: t.id, authorName: 'Treni prod', text: 'un post normale' })
    const ov = squadOverviewForGroup(g.id)
    expect(ov.produced.length).toBe(2)
    expect(ov.produced[0]!.title).toBe('Torino weekend — guida definitiva')
    expect(ov.produced[0]!.authorName).toBe('Capo prod')
    expect(ov.produced[1]!.kind).toBe('file')
  })
})
