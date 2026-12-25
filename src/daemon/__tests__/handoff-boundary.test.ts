import { afterAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createAgent, db, setDataDir, setSetting, updateAgent } from '../../main/store/db'
import {
  addGroupMember, addGroupMessage, createGroup, groupMessages, removeGroupMember, scheduleTurnsForMessage
} from '../../main/store/groups'
import { listJobs } from '../../main/store/jobs'
import { missionCommand, teamMissions } from '../../main/store/missions'
import { llmStream } from '../../main/agent/llm'
import { runGroupTurnJob } from '../group-runner'
import { makeJobRunner } from '../run-job'
import { JobWorker } from '../worker'

const finding = 'Total 42. @Leo check again'
vi.mock('../local-model', async original => ({
  ...await original<typeof import('../local-model')>(),
  localModelInstalledPathOf: () => 'fixture',
  ensureLocalTurnProvider: async (provider: unknown) => provider
}))
vi.mock('../../main/agent/llm', async original => ({
  ...await original<typeof import('../../main/agent/llm')>(),
  llmStream: vi.fn(() => ({
    drain: async () => ({
      text: finding, finishReason: 'stop', toolCalls: [], usage: { input: 5, output: 1, costUsd: 0 }
    })
  }))
}))

const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-handoff-'))
setDataDir(dir)
afterAll(() => {
  db().close()
  rmSync(dir, { recursive: true, force: true })
})

it.each(['delivered', 'denied', 'partial', 'reassign', 'revoked', 'changed', 'removed-before-pickup'])('returns one addressed assignment to the lead once on replay (%s)', async status => {
  vi.mocked(llmStream).mockClear()
  const removed = status === 'removed-before-pickup'
  const denied = status !== 'delivered'
  const partial = status === 'partial'
  const returned = !denied || partial
  const retry = !returned && status !== 'denied'
  setSetting('providers', [
    { id: 'homun-local', name: 'Local', kind: 'homun-local', enabled: true },
    { id: 'fake', name: 'Offline', kind: 'openai', enabled: true, baseUrl: 'http://127.0.0.1:9' }
  ])
  const lead = createAgent('Ada', 'Lead')
  const target = createAgent('Max', 'Reviewer')
  const peer = createAgent('Leo', 'Observer')
  const offline = { providerId: 'fake', model: 'fixture' }
  updateAgent(lead.id, offline)
  const { id } = createGroup('Studio', '', lead.id, [], lead.id)
  for (const member of [target, peer]) {
    updateAgent(member.id, { providerId: 'homun-local', model: 'qwen3.5-4b' })
    addGroupMember(id, member.id)
  }
  const { inspectMissionDocument } = await import('../../main/store/mission-document')
  const { extractDocument } = await import('../../main/agent/file-extract')
  const receipt = await inspectMissionDocument(id, 'private.txt', Buffer.from('private line 40').toString('base64'),
    'A', '40', 0, 0, extractDocument)
  if ('error' in receipt) throw Error(receipt.error)
  const sources = [{ criterion: 0, citation: 'A', excerpt: '40', documentToken: receipt.token },
    { criterion: null, citation: 'B', excerpt: '2' }]
  const root = missionCommand(id, { action: 'start', objective: 'Private brief', criteria: ['Total'], sources: retry ? sources : [] })
  const post = (text: string, summary = false) => addGroupMessage({
    groupId: id, rootId: root, authorKind: 'agent', authorId: lead.id, authorName: lead.name, depth: 1, text, summary
  })
  const assignment = partial ? '@Max verify 40 + 2, @Leo check total' : '@Max verify 40 + 2'
  const closings: string[] = []
  const turns: string[] = []
  const real = makeJobRunner(db())
  const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
    turns.push(job.agent_id)
    if (job.agent_id !== lead.id) {
      await real(job, emit)
      // Redelivery after the turn committed, before the worker acknowledges the job.
      return real(job, emit)
    }
    await runGroupTurnJob(db(), {
      now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
      runTurn: async (_, opening) => {
        if (job.payload.closing) {
          closings.push(opening)
          post(retry ? 'Total 42 from «40» [A] and «2» [B]' : denied ? 'Unverified' : 'Verified', true)
          return
        }
        const message = post(assignment)
        scheduleTurnsForMessage(message, emit)
        scheduleTurnsForMessage(message, emit)
        // The target loses its eligible local route between dispatch and execution.
        if (removed) removeGroupMember(id, target.id)
        else if (denied) updateAgent(target.id, offline)
      }
    }, job, emit)
  } }, () => {})
  for (let i = 0; i < 4; i++) {
    worker.tick()
    await worker.drain()
  }

  expect(turns[0]).toBe(lead.id)
  expect(turns.slice(1, returned ? -1 : undefined).sort()).toEqual(
    (partial ? [target.id, peer.id] : removed ? [] : [target.id]).sort()
  )
  if (returned) expect(turns.at(-1)).toBe(lead.id)
  expect(listJobs(db()).filter(j => j.payload.missionId === root && j.payload.closing)).toHaveLength(Number(returned))
  expect(closings).toHaveLength(Number(returned))
  const messages = groupMessages(id)
  const source = messages.find(m => m.text === assignment)!
  const info = teamMissions(id).get(root)!
  expect(info.calls).toBe(Number(returned))
  expect(info.delegations.map(d => d.status).sort()).toEqual(partial ? ['delivered', 'denied'] : [denied ? 'denied' : 'delivered'])
  for (const delegation of info.delegations) expect(delegation.message).toBe(source.id)
  expect(llmStream).toHaveBeenCalledTimes(Number(returned))
  const replies = messages.filter(m => m.reply_to === source.id)
  const summaries = messages.filter(m => m.summary)
  if (!returned) {
    // While the user can still pick another specialist there is no automatic closing call.
    expect(replies).toEqual([])
    expect(summaries).toEqual([])
    expect(info).toMatchObject({ state: 'incomplete', result: null })
    if (!retry) return
    db().close()
    db().open()
    db().exec('PRAGMA foreign_keys=ON')
    const current = () => teamMissions(id).get(root)!
    const command = { action: 'reassign', root, message: source.id, from: target.id, member: peer.id } as const
    expect(current().blockedAssignment).toEqual({ from: target.id, message: source.id, replacements: [peer.id] })
    for (const patch of [{member:target.id}, {member:lead.id}, {message:root}, {from:peer.id}]) {
      expect(() => missionCommand(id, {...command,...patch})).toThrow()
    }
    const late = createAgent('Late', 'Late')
    addGroupMember(id, late.id)
    updateAgent(late.id, { providerId: 'homun-local', model: 'qwen3.5-4b' })
    expect(() => missionCommand(id, {...command,member:late.id})).toThrow()
    expect(missionCommand(id, command)).toBe(root)
    expect(current().state).toBe('working')
    expect(() => missionCommand(id, command)).toThrow()
    if (status === 'revoked') removeGroupMember(id, peer.id)
    if (status === 'changed') updateAgent(peer.id, offline)
    for (let i = 0; i < 4; i++) {
      worker.tick()
      await worker.drain()
    }
    expect(current().sources).toEqual(info.sources)
    expect(current().sources[0]?.document?.sha256).toBe(receipt.document.sha256)
    expect(() => missionCommand(id, command)).toThrow()
    if (status !== 'reassign' && !removed) {
      expect(llmStream).not.toHaveBeenCalled()
      // Nobody is left to pick: the coordinator finishes once and discloses the gap.
      expect(closings).toHaveLength(1)
      expect(closings[0]).toContain('"unreturnedSpecialists":')
      expect(closings[0]).not.toContain(finding)
      expect(current().state).toBe('review')
      return
    }
    expect(turns).toEqual(removed ? [lead.id, peer.id, lead.id] : [lead.id, target.id, peer.id, lead.id])
    expect(llmStream).toHaveBeenCalledTimes(1)
    expect(vi.mocked(llmStream).mock.calls[0]![2]).toEqual([
      expect.objectContaining({role:'system',content:expect.stringContaining('reassigned')}),
      {role:'user',content:assignment}
    ])
    expect(closings).toHaveLength(1)
    for (const value of [finding, '«40» [A]', '«2» [B]']) expect(closings[0]).toContain(value)
    expect(closings[0]).not.toContain('"unreturnedSpecialists":')
    expect(current()).toMatchObject({state:'review',calls:1,root})
    expect(groupMessages(id).filter(m => m.reply_to === source.id)).toMatchObject([{author_id:peer.id,text:finding}])
    expect(() => missionCommand(id, {action:'approve', root,version:current().version,checked:[true]})).toThrow()
    return
  }
  expect(info.blockedAssignment).toBeUndefined()
  expect(replies).toMatchObject([{
    author_id: partial ? peer.id : target.id, root_id: root, text: finding, summary: 0
  }])
  expect(closings[0]).toContain(finding)
  if (partial) expect(closings[0]).toContain('"unreturnedSpecialists":1')
  else expect(closings[0]).not.toContain('"unreturnedSpecialists":')
  expect(summaries).toMatchObject([{ author_id: lead.id, root_id: root }])
  expect(info).toMatchObject({ state: 'review', result: partial ? 'Unverified' : 'Verified' })
})

it.each([
  { scenario: 'decline then explicit reassignment', answer: ' \n [[DECLINE]]\t ', declined: true, mixed: false },
  { scenario: 'one decline and one finding', answer: '[[DECLINE]]', declined: true, mixed: true },
  { scenario: 'partial answer', answer: 'I verified 40 but cannot confirm the other term.', declined: false, mixed: false },
  { scenario: 'quoted marker', answer: 'The literal "[[DECLINE]]" occurs in the document.', declined: false, mixed: false },
  { scenario: 'marker with evidence', answer: '[[DECLINE]]\nI can still verify 40.', declined: false, mixed: false }
])('specialist handoff distinguishes an explicit refusal from evidence: $scenario', async ({ answer, declined, mixed }) => {
  setSetting('providers', [
    { id: 'homun-local', name: 'Local', kind: 'homun-local', enabled: true },
    { id: 'fake', name: 'Offline', kind: 'openai', enabled: true, baseUrl: 'http://127.0.0.1:9' }
  ])
  const lead = createAgent('Ada', 'Lead')
  updateAgent(lead.id, { providerId: 'fake', model: 'fixture' })
  const { id } = createGroup('Review', '', lead.id, [], lead.id)
  const target = createAgent('Max', 'Reviewer')
  const peer = createAgent('Leo', 'Reviewer')
  for (const member of [target, peer]) {
    updateAgent(member.id, { providerId: 'homun-local', model: 'qwen3.5-4b' })
    addGroupMember(id, member.id)
  }
  const assignment = mixed ? '@Max verify 40, @Leo verify 2' : '@Max verify 40'
  const root = missionCommand(id, { action: 'start', objective: 'Check the terms', criteria: ['Total'], sources: [] })
  const current = () => teamMissions(id).get(root)!
  const closingJobs = () => listJobs(db()).filter(j => j.payload.missionId === root && j.payload.closing)
  const closings: string[] = []
  const run = makeJobRunner(db())
  const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
    if (job.agent_id !== lead.id) {
      await run(job, emit)
      await run(job, emit) // Replay after commit but before acknowledgement.
      return
    }
    await runGroupTurnJob(db(), {
      now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
      runTurn: async (_, opening) => {
        const closing = !!job.payload.closing
        if (closing) closings.push(opening)
        const message = addGroupMessage({
          groupId: id, rootId: root, authorKind: 'agent', authorId: lead.id, authorName: lead.name,
          depth: 1, text: closing ? 'Review the available evidence' : assignment, summary: closing
        })
        if (!closing) {
          scheduleTurnsForMessage(message, emit)
          scheduleTurnsForMessage(message, emit)
        }
      }
    }, job, emit)
  } }, () => {})
  const drain = async () => {
    for (let i = 0; i < 4; i++) {
      worker.tick()
      await worker.drain()
    }
  }
  const stream = vi.mocked(llmStream)
  stream.mockClear()
  await stream.withImplementation((_provider, _model, messages) => {
    const system = String(messages[0]?.content)
    const replacement = system.includes('reassigned') || system.includes('recipient 2 of 2')
    return {
      async *[Symbol.asyncIterator]() {},
      drain: async () => ({
        text: replacement ? 'Second finding' : answer,
        finishReason: 'stop', toolCalls: [], usage: { input: 5, output: 1, costUsd: 0.125 }
      })
    }
  }, async () => {
    await drain()
    const sources = groupMessages(id).filter(m => m.text === assignment)
    expect(sources).toHaveLength(1)
    const message = sources[0]!.id
    const replies = () => groupMessages(id).filter(m => m.reply_to === message)
    const summaries = () => groupMessages(id).filter(m => m.summary)
    const targetStatus = { member: target.id, message, status: declined ? 'declined' : 'delivered' }
    expect(current().delegations).toContainEqual(expect.objectContaining(targetStatus))
    expect(current().charges).toContainEqual(expect.objectContaining({
      agent: target.id, source: 'mission-delegate', calls: 1, input: 5, output: 1, cost: 0.125
    }))
    if (declined) expect(groupMessages(id).some(m => m.author_id === target.id)).toBe(false)
    if (declined && !mixed) {
      expect(stream).toHaveBeenCalledTimes(1)
      expect(replies()).toEqual([])
      expect(summaries()).toEqual([])
      expect(closings).toEqual([])
      expect(closingJobs()).toEqual([])
      expect(current()).toMatchObject({ state: 'incomplete', result: null, calls: 1, cost: 0.125 })
      db().close()
      db().open()
      db().exec('PRAGMA foreign_keys=ON')
      await drain()
      expect(current()).toMatchObject({
        state: 'incomplete', result: null, calls: 1, cost: 0.125,
        delegations: [targetStatus], blockedAssignment: { from: target.id, message, replacements: [peer.id] }
      })
      expect(stream).toHaveBeenCalledTimes(1)
      expect(closingJobs()).toEqual([])
      const command = { action: 'reassign', root, message, from: target.id, member: peer.id } as const
      expect(missionCommand(id, command)).toBe(root)
      expect(() => missionCommand(id, command)).toThrow()
      await drain()
      expect(() => missionCommand(id, command)).toThrow()
    }

    const calls = declined ? 2 : 1
    expect(stream).toHaveBeenCalledTimes(calls)
    expect(current()).toMatchObject({ state: 'review', calls, cost: calls * 0.125, unknown: 0 })
    expect(current().delegations).toHaveLength(calls)
    expect(current().delegations).toContainEqual(expect.objectContaining(targetStatus))
    if (declined) {
      expect(current().delegations).toContainEqual(expect.objectContaining({ member: peer.id, message, status: 'delivered' }))
    }
    const evidence = declined ? 'Second finding' : answer
    expect(replies()).toMatchObject([{ author_id: declined ? peer.id : target.id, text: evidence, summary: 0 }])
    expect(summaries()).toHaveLength(1)
    expect(closingJobs()).toHaveLength(1)
    expect(closings).toHaveLength(1)
    expect(closings[0]).toContain(evidence)
    expect(closings[0]).not.toContain('"unreturnedSpecialists":')
    if (mixed) expect(closings[0]).toContain('"declinedSpecialists":1')
    else expect(closings[0]).not.toContain('"declinedSpecialists":')
  })
})
