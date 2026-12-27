// Test del piano di ripresa (puro): dato il transcript e l'id dell'entry che
// apre il turno, decide se il turno era già concluso, quali tool-call sono
// rimaste senza esito e quali approval vanno fatte scadere. Nessun effetto:
// chi applica il piano è runTurn.
import { describe, expect, it } from 'vitest'
import { neverAnswered, planResume, resumedWeb, resumedExternalEvidence } from '../resume'
import type { TranscriptEntry } from '../../../shared/types'

const mk = (
  id: number, kind: TranscriptEntry['kind'], role: TranscriptEntry['role'],
  content: string, meta: Record<string, unknown> | null = null
): TranscriptEntry => ({ id, agentId: 'a', kind, role, content, meta, createdAt: 0 })

it('after a restart a Mac command that was only asking for a folder is not told as never run', () => {
  const call = mk(2, 'tool-call', 'assistant', 'comando_mac', { id: 'c', name: 'comando_mac' })
  const card = (extra: Record<string, unknown>) => mk(3, 'approval', 'system', '', { tool: 'comando_mac', status: 'pending', ...extra })
  expect(neverAnswered(call, [card({})])).toBe(true)
  expect(neverAnswered(call, [card({ message: { type: 'folder-ask' } })])).toBe(false)
})

describe('planResume (puro)', () => {
  const user = mk(1, 'message', 'user', 'deploy')

  it('ultimo entry dopo entryId = messaggio assistant con testo → turno già concluso', () => {
    const entries = [user, mk(2, 'message', 'assistant', 'fatto')]
    const plan = planResume(entries, 1)
    expect(plan.alreadyComplete).toBe(true)
    expect(plan.interruptedToolCalls).toEqual([])
    expect(plan.pendingApprovals).toEqual([])
  })

  it('a request that waited for a model is not finished by the turn of another one', () => {
    const entries = [user, mk(2, 'message', 'user', 'altro'), mk(3, 'message', 'assistant', 'fatto'), mk(4, 'event', 'system', '', { turnEnd: 'FINISHED' })]
    expect(planResume(entries, 2, 4).alreadyComplete).toBe(false)
    expect(planResume([...entries, mk(5, 'event', 'system', '', { turnEnd: 'FINISHED' })], 2, 4).alreadyComplete).toBe(true)
  })

  it('assistant vuoto (crash durante lo streaming) → NON concluso', () => {
    expect(planResume([user, mk(2, 'message', 'assistant', '')], 1).alreadyComplete).toBe(false)
  })

  it('tool-call senza tool-result → interrotta (l\'esito è andato perso col crash)', () => {
    const entries = [
      user,
      mk(2, 'message', 'assistant', ''),
      mk(3, 'tool-call', 'assistant', 'run-command', { id: 'c1', name: 'run-command', arguments: '{}' }),
      mk(4, 'tool-call', 'assistant', 'run-command', { id: 'c2', name: 'run-command', arguments: '{}' }),
      mk(5, 'tool-result', 'system', 'ok', { callId: 'c2' })
    ]
    const plan = planResume(entries, 1)
    expect(plan.alreadyComplete).toBe(false)
    expect(plan.interruptedToolCalls.map((e) => e.meta?.id)).toEqual(['c1'])
  })

  it('approval ancora pending dell\'agente → da marcare expired (anche prima di entryId)', () => {
    const stale = mk(0, 'approval', 'system', 'x', { approvalId: 'ap0', status: 'pending' })
    const entries = [
      stale, user,
      mk(2, 'message', 'assistant', ''),
      mk(3, 'approval', 'system', 'y', { approvalId: 'ap1', status: 'pending' }),
      mk(4, 'approval', 'system', 'z', { approvalId: 'ap2', status: 'allowed' })
    ]
    const plan = planResume(entries, 1)
    expect(plan.pendingApprovals.map((e) => e.meta?.approvalId)).toEqual(['ap0', 'ap1'])
  })

  it('crash prima del modello: niente dopo entryId → ripresa senza riparazioni', () => {
    const plan = planResume([user], 1)
    expect(plan.alreadyComplete).toBe(false)
    expect(plan.interruptedToolCalls).toEqual([])
    expect(plan.pendingApprovals).toEqual([])
  })

  it('le tool-call di turni precedenti (prima di entryId) non vengono riparate', () => {
    const entries = [
      mk(0, 'tool-call', 'assistant', 'run-command', { id: 'c0', name: 'run-command', arguments: '{}' }),
      user,
      mk(2, 'message', 'assistant', 'fatto')
    ]
    const plan = planResume(entries, 1)
    expect(plan.interruptedToolCalls).toEqual([])
    expect(plan.alreadyComplete).toBe(true)
  })
})

it('expires interrupted secure approvals and keeps independent drafts',()=>{
  const secure=mk(2,'send-message','assistant','',{approvalId:'secure',status:'pending'})
  const draft=mk(3,'send-message','assistant','',{message:{type:'draft'},status:'pending'})
  expect(planResume([secure,draft],1).pendingApprovals).toEqual([secure])
})

describe('resuming a scoped web lookup', () => {
  const opening = mk(1, 'message', 'user', 'Check the timetable')
  const call = mk(2, 'tool-call', 'assistant', 'web_fetch', { id: 'rail', name: 'web_fetch' })
  const url = 'https://rail.example/japan/trains'
  const result = mk(3, 'tool-result', 'system', '<pagina_web url="' + url + '">\n08:14 Tokyo Kyoto\n</pagina_web>', {
    callId: 'rail', webEvidence: true, webContent: true, finalUrl: url
  })
  const rows = [opening, call, result]

  it('keeps the web check but drops the old offer and URLs on a correction', () => {
    const revision = mk(4, 'message', 'user', 'Change the date', { revisionOf: 1 })
    expect(resumedWeb([...rows, revision], 1, 4)).toEqual({ sawWeb: true, contaminated: true, page: '', links: [] })
    expect(resumedWeb(rows, 1, 0).page).toBe('08:14 Tokyo Kyoto')
  })

  it('does not borrow a later page or a result from another call', () => {
    for (const boundary of [mk(2, 'message', 'user', 'Next'), mk(2, 'event', 'system', '', { turnEnd: 'FINISHED' })]) {
      expect(resumedWeb([opening, boundary, { ...call, id: 3 }, { ...result, id: 4 }], 1, 0).sawWeb).toBe(false)
    }
    expect(resumedWeb([opening, call, { ...result, meta: { ...result.meta, callId: 'other' } }], 1, 0).page).toBe('')
    expect(resumedWeb([...rows, { ...call, id: 4 }], 1, 0).page).toBe('')
  })

  it('rejects truncated envelopes and legacy cache hits without diagnostic flags', () => {
    const cached = { ...result, content: result.content.replace('08:14', '[already read in this turn: same content]\n08:14') }
    expect(resumedWeb([opening, call, cached], 1, 0).page).toBe('')
    expect(resumedWeb([opening, call, { ...result, content: result.content.slice(0, -4) }], 1, 0).page).toBe('')
  })
})

describe('resuming external evidence', () => {
  const start = mk(1, 'message', 'user', 'Read', { work: { root: 1 } })
  const result = mk(3, 'tool-result', 'system', 'Data', { mcpEvidence: true, webEvidence: true })
  const resumed = (rows: TranscriptEntry[]) => resumedExternalEvidence(rows, 1, start.agentId)

  it('keeps external provenance across inline corrections, even on a failed connector page', () => {
    const revision = mk(2, 'message', 'user', 'Only Friday', { revisionOf: 1 })
    expect(resumed([start, revision, result])).toBe(true)
    expect(resumed([start, { ...result, meta: { mcpEvidence: true, error: true } }])).toBe(true)
  })

  it('distinguishes imported skills from empty web results and clean local reads', () => {
    const call = (name: string) => mk(2, 'tool-call', 'assistant', name, { name, id: 'a' })
    const evidence = { ...result, meta: { callId: 'a', webEvidence: true } }
    expect(resumed([start, call('skill'), evidence])).toBe(true)
    expect(resumed([start, call('skill'), { ...result, meta: { callId: 'a' } }])).toBe(false)
    expect(resumed([start, call('skill'), call('web_fetch'), evidence])).toBe(false)
    expect(resumed([start, call('web_search'), evidence])).toBe(false)
    expect(resumed([start, call('read_document'), { ...result, meta: { libraryRead: 'doc-1' } }])).toBe(false)
    expect(resumed([start, { ...result, meta: { webEvidence: true, webContent: true } }])).toBe(true)
    // A file from a site, read before the interruption
    expect(resumed([start, { ...result, meta: { callId: 'b', externalData: true } }])).toBe(true)
  })

  it('cannot borrow another task, mission, agent, job or a result below the access floor', () => {
    expect(resumed([result])).toBe(false)
    expect(resumed([start, { ...result, agentId: 'other' }])).toBe(false)
    for (const extra of [{ missionRoot: 4 }, { taskId: 7 }, { mcpEvidence: false }]) {
      expect(resumed([start, { ...result, meta: { ...result.meta, ...extra } }])).toBe(false)
    }
    for (const boundary of [
      mk(2, 'event', 'system', '', { turnEnd: 'FINISHED' }),
      mk(2, 'message', 'user', 'New job'),
      mk(2, 'message', 'user', 'Separate correction', { revisionOf: 1, queueJobId: 2 })
    ]) expect(resumed([start, boundary, result])).toBe(false)
  })
})
