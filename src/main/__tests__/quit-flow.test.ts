// Quitting stops everything, and asks first when a bot is working. While the Mac turns
// off the question ends by itself after thirty seconds.
import { describe, expect, it, vi } from 'vitest'
import { createQuitFlow, POWER_OFF_ANSWER_MS, type QuitAnswer, type QuitQuestion, type WorkNow } from '../quit-flow'

const busy: WorkNow = { working: true, names: ['Marta'] }
const settle = () => new Promise((r) => setImmediate(r))

function setup(work: WorkNow | null | Error, answers: Array<QuitAnswer | 'wait' | Error> = []) {
  const done: string[] = []
  const stays = { n: 0 }
  const questions: QuitQuestion[] = []
  const timers: Array<{ fn: () => void; ms: number; live: boolean }> = []
  const event = { preventDefault: vi.fn() }
  const state = { now: 1_000, passes: false, stopFails: false }
  const flow = createQuitFlow({
    work: async () => { if (work instanceof Error) throw work; return work },
    ask: (q) => {
      questions.push(q)
      const a = answers.shift() ?? 'wait'
      if (a instanceof Error) return Promise.reject(a)
      if (a !== 'wait') return Promise.resolve(a)
      // like the native dialog: closing it answers with the cancel button
      return new Promise((resolve) => q.signal.addEventListener('abort', () => resolve('cancel')))
    },
    toBackground: () => done.push('background'),
    stay: () => { stays.n++ },
    leaving: () => done.push('leaving'),
    stopEverything: async () => { done.push('stop'); if (state.stopFails) throw Error('stuck') },
    quit: () => { done.push('quit'); expect(flow.beforeQuit(event)).toBe(true) },
    passes: () => state.passes,
    now: () => state.now,
    setTimeout: (fn, ms) => timers.push({ fn, ms, live: true }) - 1,
    clearTimeout: (h) => { timers[h as number]!.live = false },
    log: () => undefined
  })
  return { flow, done, stays, questions, timers, event, state }
}
const everything = ['leaving', 'stop', 'quit']

describe('quitting Homun', () => {
  it('nobody works: everything stops, without a question', async () => {
    const t = setup({ working: false, names: [] })
    expect(t.flow.beforeQuit(t.event)).toBe(false)
    expect(t.event.preventDefault).toHaveBeenCalledOnce()
    await settle()
    expect(t.questions).toEqual([])
    expect(t.done).toEqual(everything)
  })

  it.each([
    ['quit', everything],
    ['background', ['background']],
    ['cancel', []]
  ] as Array<[QuitAnswer, string[]]>)('a bot works, answer «%s»', async (answer, expected) => {
    const t = setup(busy, [answer])
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.questions.map((q) => [q.names, q.poweringOff])).toEqual([[['Marta'], false]])
    expect(t.timers).toEqual([])
    expect(t.done).toEqual(expected)
  })

  it('after «cancel» the next quit asks again', async () => {
    const t = setup(busy, ['cancel', 'quit'])
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.flow.beforeQuit(t.event)).toBe(false)
    await settle()
    expect(t.questions).toHaveLength(2)
    expect(t.done).toEqual(everything)
  })

  it('a second quit while the question is open does not open another one', async () => {
    const t = setup(busy)
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.flow.beforeQuit(t.event)).toBe(false)
    await settle()
    expect(t.questions).toHaveLength(1)
  })

  it.each([[null], [Error('lost')]])('an engine that does not answer counts as work: it asks (%s)', async (work) => {
    const t = setup(work, ['cancel'])
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.questions[0]!.names).toEqual([])
    expect(t.done).toEqual([])
  })

  it('a stop or a question that fails never keeps the person inside', async () => {
    const stuck = setup({ working: false, names: [] })
    stuck.state.stopFails = true
    stuck.flow.beforeQuit(stuck.event)
    await settle()
    expect(stuck.done).toEqual(everything)
    const mute = setup(busy, [Error('no dialog')])
    mute.flow.beforeQuit(mute.event)
    await settle()
    expect(mute.done).toEqual(['quit'])
  })

  it('an update, a move and a signal pass at once and stop nothing', () => {
    const update = setup(busy)
    update.state.passes = true
    expect(update.flow.beforeQuit(update.event)).toBe(true)
    const signal = setup(busy)
    signal.flow.letGo()
    expect(signal.flow.beforeQuit(signal.event)).toBe(true)
    expect([...update.done, ...signal.done]).toEqual([])
    expect(signal.event.preventDefault).not.toHaveBeenCalled()
  })
})

describe('turning the Mac off with a bot at work', () => {
  it('without an answer it closes after thirty seconds', async () => {
    const t = setup(busy)
    t.flow.powerOff()
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.questions[0]!.poweringOff).toBe(true)
    expect(t.timers.map((x) => x.ms)).toEqual([POWER_OFF_ANSWER_MS])
    expect(t.done).toEqual([])
    t.timers[0]!.fn()
    await settle()
    expect(t.done).toEqual(everything)
  })

  it('an answer stops the clock, and a later quit is an ordinary one', async () => {
    const t = setup(busy, ['cancel', 'cancel'])
    t.flow.powerOff()
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.timers[0]!.live).toBe(false)
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.questions.map((q) => q.poweringOff)).toEqual([true, false])
    expect(t.done).toEqual([])
  })

  it.each([['cancel', 1], ['background', 1], ['quit', 0]] as Array<[QuitAnswer, number]>)('answer «%s»: the engine is told to stay %i times', async (answer, times) => {
    const t = setup(busy, [answer])
    t.flow.powerOff()
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.stays.n).toBe(times)
  })

  it('a question already open is asked again with the clock, or it would hold the Mac forever', async () => {
    const t = setup(busy)
    t.flow.beforeQuit(t.event)
    await settle()
    t.flow.powerOff()
    await settle()
    expect(t.questions.map((q) => q.poweringOff)).toEqual([false, true])
    t.timers[0]!.fn()
    await settle()
    expect(t.done).toEqual(everything)
  })

  it('a power off stopped elsewhere long ago does not count any more', async () => {
    const t = setup(busy, ['cancel'])
    t.flow.powerOff()
    t.state.now += 10 * 60_000
    t.flow.beforeQuit(t.event)
    await settle()
    expect(t.questions[0]!.poweringOff).toBe(false)
  })
})
