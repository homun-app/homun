// Every job of every bot, as the Library tells them: also what was asked in a chat, which the old page left out.
import { describe, expect, it } from 'vitest'
import type { GlobalActivityData, TranscriptEntry } from '../../../../shared/types'
import { byDay, jobGroups, libraryJobs, matchesJob } from '../library-jobs'

const T0 = new Date(2026, 11, 29, 10, 0).getTime(), M = 60_000
let id = 0
const say = (agentId: string, role: TranscriptEntry['role'], content: string, min: number, meta: Record<string, unknown> = {}, kind: TranscriptEntry['kind'] = role === 'user' ? 'message' : 'send-message'): TranscriptEntry =>
  ({ id: ++id, agentId, kind, role, content, meta, createdAt: T0 + min * M }) as TranscriptEntry
const data = (more: object): GlobalActivityData => ({ tasks: [], runs: [], waiting: [], requests: [], teams: [], ...more }) as unknown as GlobalActivityData
const step = (agentId: string, min: number, meta: Record<string, unknown> = {}): TranscriptEntry => say(agentId, 'assistant', 'web_search', min, meta, 'tool-call')

describe('libraryJobs', () => {
  it('has what you asked in a chat, with its last words, and leaves out a chat where nothing was done', () => {
    const jobs = libraryJobs(data({ requests: [
      say('a', 'user', 'Cerca i prezzi delle farine', 0), step('a', 1), say('a', 'assistant', 'Rossi è il più basso.\n\nTutto il resto.', 2),
      say('b', 'user', 'Ciao', 0), say('b', 'assistant', 'Ciao!', 1)
    ] }), [{ id: 'a', status: 'idle' }, { id: 'b', status: 'idle' }])
    expect(jobs.map((j) => [j.agentId, j.title, j.group, j.from, j.said])).toEqual([['a', 'Cerca i prezzi delle farine', 'done', 'you', 'Rossi è il più basso.']])
  })

  it('puts who waits for you first, then who works, then the newest', () => {
    const jobs = libraryJobs(data({ requests: [
      say('a', 'user', 'Finito', 0), step('a', 1), say('a', 'assistant', 'Ecco', 2),
      say('b', 'user', 'In corso', 3), step('b', 4), say('c', 'user', 'Aspetta', 1), step('c', 2)
    ] }), [{ id: 'a', status: 'idle' }, { id: 'b', status: 'running' }, { id: 'c', status: 'paused-for-approval' }])
    expect(jobs.map((j) => [j.title, j.group])).toEqual([['Aspetta', 'waiting'], ['In corso', 'working'], ['Finito', 'done']])
    expect(jobs.filter((j) => matchesJob(j, 'waiting')).map((j) => j.title)).toEqual(['Aspetta'])
    expect(jobs.filter((j) => matchesJob(j, 'mine'))).toHaveLength(3)
    expect(jobGroups(jobs, T0 + 5 * M).map((g) => g.key).slice(0, 2)).toEqual(['waiting', 'running'])
  })

  it('has what was asked to a team when somebody did something for it, once, under the team', () => {
    const team = { id: 7, name: 'Acquisti', coordinatorId: 'a', busy: false, messages: [
      { id: 1, own: true, text: 'Ordinate la farina', at: T0 }, { id: 2, own: false, text: 'Ordine pronto', at: T0 + 5 * M }, { id: 3, own: true, text: 'Grazie', at: T0 + 6 * M }
    ] }
    const all = data({ requests: [step('a', 1, { squadId: 7 })], teams: [team] })
    expect(libraryJobs(all, [{ id: 'a', status: 'idle' }]).map((j) => [j.team?.name, j.title, j.group, j.said])).toEqual([['Acquisti', 'Ordinate la farina', 'done', 'Ordine pronto']])
    const busy = libraryJobs({ ...all, teams: [{ ...team, busy: true }] } as GlobalActivityData, [{ id: 'a', status: 'running' }], new Set([7]))
    expect(busy.filter((j) => j.team).map((j) => [j.title, j.group])).toEqual([['Grazie', 'waiting'], ['Ordinate la farina', 'done']])
  })

  it('groups by day, the newest day and the newest thing first', () => {
    const groups = byDay([1, 26 * 60, 2].map((min) => T0 - min * M), (x) => x, T0)
    expect(groups.map((g) => g.items.map((x) => (T0 - x) / M))).toEqual([[1, 2], [26 * 60]])
  })
})
