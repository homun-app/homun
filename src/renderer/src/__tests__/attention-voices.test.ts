// Test di BC3 (fase barra-ordine, tappa 3): la funzione pura attentionVoices.
// Mostra solo voci in stato 'aspetta-te' e poi 'lavora' (bot, squadre, anche
// fissati), nell'ordine di orderRows dentro ciascun gruppo, esclusa la chat
// aperta adesso; niente 'finito' né non letti; troncamento a 3 + N.
import { describe, expect, it } from 'vitest'
import type { Agent, GroupInfo } from '../../../shared/types'
import {
  ATTENTION_LIMIT,
  agentKey,
  attentionVoices,
  buildSidebarModel,
  groupKey
} from '../sidebar-utils'

const mkAgent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id,
  name,
  emoji: '🤖',
  role: 'assistant',
  status: 'idle',
  unread: 0,
  createdAt: 1000,
  ...over
} as Agent)

const mkGroup = (id: number, name: string, memberIds: string[], over: Partial<GroupInfo> = {}): GroupInfo => ({
  id,
  name,
  coordinatorId: memberIds[0] ?? '',
  members: memberIds.map((agentId, i) => ({ agentId, role: i === 0 ? 'coordinator' : 'member', joinedAt: 1000 })),
  createdAt: 1000,
  ...over
} as GroupInfo)

describe('BC3: attentionVoices', () => {
  it('gruppo vuoto quando nessuno aspetta o lavora (anche con finito e non letti)', () => {
    const main = mkAgent('m', 'Homun', { unread: 5 })
    const b1 = mkAgent('b1', 'Bollette', { unread: 3 })
    const b2 = mkAgent('b2', 'Appunti')
    const model = buildSidebarModel([main, b1, b2], [], 'm', '', new Set(), {
      states: { m: 'idle', b1: 'happy', b2: 'idle' }
    })
    expect(attentionVoices(model, null)).toEqual({ visible: [], more: 0, total: 0 })
  })

  it('ordina prima aspetta-te poi lavora, con orderRows dentro ciascun gruppo (bot, squadre, fissati)', () => {
    const main = mkAgent('m', 'Homun', { createdAt: 100 })
    const wOld = mkAgent('w1', 'Bollette', { createdAt: 200 })
    const wNew = mkAgent('w2', 'Contabile', { createdAt: 500 })
    const lOld = mkAgent('l1', 'Ricerche', { createdAt: 300 })
    const lNew = mkAgent('l2', 'Appunti', { createdAt: 600 })
    const tm = mkAgent('tm1', 'Guida', { createdAt: 400 })
    const team = mkGroup(7, 'Weekend', ['tm1'], { lastMessageAt: 450 })
    const model = buildSidebarModel([main, wOld, wNew, lOld, lNew, tm], [team], 'm', '', new Set(), {
      pins: [agentKey('m'), agentKey('l1')],
      states: {
        m: 'thinking',
        w1: 'waiting',
        w2: 'waiting',
        l1: 'speaking',
        l2: 'listening',
        tm1: 'waiting'
      },
      lastSendAt: { m: 150, w1: 200, w2: 500, l1: 300, l2: 600 }
    })
    // aspettano: w2 (500), team 7 (450), w1 (200) -> 3 visibili
    // lavorano: l2 (600), l1 (300, fissato), m (150, fissato) -> +3
    const res = attentionVoices(model, null)
    expect(ATTENTION_LIMIT).toBe(3)
    expect(res.visible.map((v) => [v.key, v.status, v.kind])).toEqual([
      [agentKey('w2'), 'aspetta-te', 'bot'],
      [groupKey(7), 'aspetta-te', 'team'],
      [agentKey('w1'), 'aspetta-te', 'bot']
    ])
    expect(res.more).toBe(3)
    expect(res.total).toBe(6)
  })

  it('include i bot che lavorano dopo quelli che aspettano e include il principale fissato', () => {
    const main = mkAgent('m', 'Homun', { createdAt: 100 })
    const b1 = mkAgent('b1', 'Spesa', { createdAt: 200 })
    const b2 = mkAgent('b2', 'Note', { createdAt: 300 })
    const model = buildSidebarModel([main, b1, b2], [], 'm', '', new Set(['b2']), {
      states: { m: 'thinking', b1: 'speaking', b2: 'idle' },
      lastSendAt: { m: 400, b1: 250, b2: 100 }
    })
    // b2 ha childWaiting -> 'aspetta-te'; poi m (400) e b1 (250) -> 'lavora'
    const res = attentionVoices(model, null)
    expect(res.visible.map((v) => [v.key, v.status, v.kind])).toEqual([
      [agentKey('b2'), 'aspetta-te', 'bot'],
      [agentKey('m'), 'lavora', 'main'],
      [agentKey('b1'), 'lavora', 'bot']
    ])
    expect(res.more).toBe(0)
    expect(res.total).toBe(3)
  })

  it('esclude la chat aperta adesso (sia bot sia squadra)', () => {
    const main = mkAgent('m', 'Homun')
    const b1 = mkAgent('b1', 'Bollette')
    const tm = mkAgent('tm1', 'Coord')
    const team = mkGroup(3, 'Viaggio', ['tm1'], { lastMessageAt: 500 })
    const model = buildSidebarModel([main, b1, tm], [team], 'm', '', new Set(), {
      states: { m: 'idle', b1: 'waiting', tm1: 'thinking' },
      lastSendAt: { b1: 400 }
    })
    // aprendo b1, resta solo la squadra
    expect(attentionVoices(model, agentKey('b1')).visible.map((v) => v.key)).toEqual([groupKey(3)])
    // aprendo la squadra, resta solo b1
    expect(attentionVoices(model, groupKey(3)).visible.map((v) => v.key)).toEqual([agentKey('b1')])
  })

  it('ignora stato finito (happy) e non letti anche su squadre e fissati', () => {
    const main = mkAgent('m', 'Homun', { unread: 10 })
    const b1 = mkAgent('b1', 'Finito', { unread: 4 })
    const tm = mkAgent('tm1', 'Coord', { unread: 2 })
    const team = mkGroup(1, 'TeamHappy', ['tm1'])
    const model = buildSidebarModel([main, b1, tm], [team], 'm', '', new Set(), {
      pins: [agentKey('m'), groupKey(1)],
      states: { m: 'happy', b1: 'happy', tm1: 'happy' }
    })
    expect(attentionVoices(model, null)).toEqual({ visible: [], more: 0, total: 0 })
  })

  it('troncamento a 3 + N: 5 voci → 3 visibili e more = 2', () => {
    const main = mkAgent('m', 'Homun')
    const bots = [1, 2, 3, 4, 5].map((i) => mkAgent(`b${i}`, `Bot ${i}`, { createdAt: i * 100 }))
    const states: Record<string, 'thinking'> = { b1: 'thinking', b2: 'thinking', b3: 'thinking', b4: 'thinking', b5: 'thinking' }
    const model = buildSidebarModel([main, ...bots], [], 'm', '', new Set(), { states })
    const res = attentionVoices(model, null)
    expect(res.visible).toHaveLength(3)
    expect(res.visible.map((v) => v.key)).toEqual([agentKey('b5'), agentKey('b4'), agentKey('b3')])
    expect(res.more).toBe(2)
    expect(res.total).toBe(5)
  })
})
