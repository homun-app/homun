// Test dei trigger connector_poll (fase 6): tick con tool MCP FINTO — la
// prima esecuzione registra gli id esistenti senza scatenare eventi, poi un
// evento per ogni id NUOVO (solo quelli); preset calendar_event che programma
// il job a start - offsetMinutes; il trigger con tool non read-only viene
// RIFIUTATO alla creazione (validazione con toolsOfServer finto). Store reale
// su directory temporanea, orologio controllato dal test.
import { describe, expect, it, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { join } from 'node:path'

// toolsOfServer finto (per la validazione readOnly in api.ts)
const h = vi.hoisted(() => ({
  tools: [] as Array<{ name: string; description: string; annotations?: { readOnlyHint?: boolean } }>,
  unreachable: [] as string[]
}))
vi.mock('../../main/mcp', () => ({
  toolsOfServer: async (id: string) => {
    if (h.unreachable.includes(id)) throw new Error('server not found')
    return h.tools
  },
  listServers: () => [],
  callTool: async () => ''
}))

const { setDataDir, dataDir, db, createRoutine, getSetting } = await import('../../main/store/db')
const { tickConnectorPolls } = await import('../scheduler')
const { listJobs } = await import('../../main/store/jobs')
const { buildApiMethods } = await import('../api')
import type { PollDeps } from '../scheduler'
import type { JobWorker } from '../worker'
import type { RoutineTrigger, SandbotEvent } from '../../shared/types'
import { setSetting } from '../../main/store/db'

const AGENT = 'agent_p'
let clock = 0
let mcpOutput = '[]'
const mcpCalls: Array<{ tool: string; args: Record<string, unknown> }> = []

const pollDeps = (): PollDeps => ({
  db: db(),
  emit: () => undefined,
  now: () => clock,
  callMcpTool: async (tool, args) => {
    mcpCalls.push({ tool, args })
    return mcpOutput
  }
})

const mkPollRoutine = (trigger: Partial<Extract<RoutineTrigger, { type: 'connector_poll' }>>): number => {
  const r = createRoutine(AGENT, 'Poll', 'guarda la posta', '0 0 1 1 *', {
    trigger: { type: 'connector_poll', connectorId: 'gmail', tool: 'mcp__gmail__search', intervalMin: 2, idField: 'messages[].id', ...trigger }
  })
  // il primo poll è dovuto un intervallo dopo la creazione: si manda il
  // clock avanti rispetto al created_at (reale) della routine
  clock = Math.max(clock, Date.now() + 3 * 60_000)
  return r.id
}

beforeAll(() => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-polls-test-'))
  setDataDir(dir)
  // fase 17c: la lingua dei testi del daemon è l'italiano (come prima)
  setSetting('ui.activeLanguage', 'it')
  dataDir()
  db()
})
afterAll(() => rmSync(dataDir(), { recursive: true, force: true }))

beforeEach(() => {
  // clock controllato ma coerente con created_at (Date.now() reale in createRoutine)
  clock = Date.now()
  mcpOutput = '[]'
  mcpCalls.length = 0
  h.tools = [{ name: 'mcp__gmail__search', description: 'search', annotations: { readOnlyHint: true } }]
  h.unreachable.length = 0
  const d = db()
  d.exec('DELETE FROM jobs')
  d.exec('DELETE FROM routines')
  d.exec('DELETE FROM settings')
  // fase 17c: la lingua dei testi del daemon è l'italiano (come prima)
  setSetting('ui.activeLanguage', 'it')
})

describe('tickConnectorPolls: id nuovi, prima esecuzione silenziosa', () => {
  it.each([false, true])('primes only the replacement dataset, even with overlapping IDs (email %s)', async email => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine(email ? { preset: 'email' } : {})
    const original = getRoutine(id)!.trigger!
    if (original.type !== 'connector_poll') throw Error('missing poll')
    const poll = async (...ids: string[]) => {
      mcpOutput = JSON.stringify({ messages: ids.map(id => ({ id })) })
      await tickConnectorPolls(pollDeps(), clock += 180000)
    }
    await poll('old', 'same')
    updateRoutine(id, { trigger: { ...original, args: { folder: 'B', page: 1 } } })
    await poll('existing', 'same')
    updateRoutine(id, { trigger: { ...original, intervalMin: 1, args: { page: 1, folder: 'B' } } })
    await poll('existing', 'same', 'old')
    expect(listJobs(db()).map(job => job.payload.event)).toMatchObject([{ data: { id: 'old' } }])
  })

  it.each([{}, { messages: null }, { messages: [{ id: 'existing' }, {}] }, { messages: [{ id: '' }] }])(
    'does not prime mail from an incomplete result %j', async result => {
      const id = mkPollRoutine({ preset: 'email', pauseOnErrors: true })
      const poll = async (value: unknown) => {
        mcpOutput = JSON.stringify(value)
        await tickConnectorPolls(pollDeps(), clock += 180000)
      }
      await poll(result)
      expect(getSetting('trigger.seen.' + id, null)).toBeNull()
      expect(getSetting('trigger.fail.' + id, 0)).toBe(1)
      await poll({ messages: [{ id: 0 }, { id: 'existing' }] })
      await poll({ messages: [{ id: 0 }, { id: 'new' }] })
      expect(listJobs(db()).map(job => job.payload.event)).toMatchObject([{ data: { id: 'new' } }])
    })

  it('accepts a complete empty collection and rejects a missing branch', async () => {
    const id = mkPollRoutine({ idField: 'folders[].messages[].id' })
    for (const folders of [[{ messages: [] }, {}], [], [{ messages: [{ id: 'first' }] }]]) {
      mcpOutput = JSON.stringify({ folders })
      await tickConnectorPolls(pollDeps(), clock += 180000)
      if (folders.length === 2) expect(getSetting('trigger.seen.' + id, null)).toBeNull()
    }
    expect(listJobs(db()).map(job => job.payload.event)).toMatchObject([{ data: { id: 'first' } }])
  })

  it('la prima esecuzione registra gli id esistenti SENZA eventi', async () => {
    const id = mkPollRoutine({})
    mcpOutput = JSON.stringify({ messages: [{ id: 'm1', subject: 'a' }, { id: 'm2', subject: 'b' }] })
    await tickConnectorPolls(pollDeps(), clock)
    expect(mcpCalls).toHaveLength(1)
    expect(listJobs(db())).toHaveLength(0) // nessun evento
    expect(getSetting(`trigger.seen.${id}`, { ids: [], primed: false })).toEqual({ ids: ['m1', 'm2'], primed: true })
  })

  it('le esecuzioni successive producono un evento SOLO per gli id nuovi', async () => {
    const id = mkPollRoutine({ preset: 'email' })
    mcpOutput = JSON.stringify({ messages: [{ id: 'm1' }] })
    await tickConnectorPolls(pollDeps(), clock) // prime silenzioso
    mcpOutput = JSON.stringify({ messages: [{ id: 'm1' }, { id: 'm2', subject: 'Nuova!' }] })
    clock += 3 * 60_000
    await tickConnectorPolls(pollDeps(), clock)
    const jobs = listJobs(db())
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.kind).toBe('routine-run')
    // fase 17c correzioni (D1): titolo inglese + kind/item per la bolla UI
    expect(jobs[0]!.payload.event).toMatchObject({ source: 'connector_poll', kind: 'newEmail', item: 'Nuova!', title: 'New email: Nuova!' })
    expect((jobs[0]!.payload.event as { data?: unknown }).data).toMatchObject({ id: 'm2', subject: 'Nuova!' })
    // gli id visti ora comprendono anche m2
    expect(getSetting(`trigger.seen.${id}`, { ids: [], primed: false }).ids).toEqual(['m1', 'm2'])
  })

  it('deduplicates within one response per routine and keeps distinct IDs with identical subjects', async () => {
    const routines = [mkPollRoutine({}), mkPollRoutine({ preset: 'email' })]
    mcpOutput = JSON.stringify({ messages: [{ id: 'm1' }, { id: 'm1' }] })
    await tickConnectorPolls(pollDeps(), clock)
    expect(listJobs(db())).toHaveLength(0)

    const messages = ['m1', 'm2', 'm3', 'm2'].map(id => ({ id, subject: 'Listino' }))
    mcpOutput = JSON.stringify({ messages })
    for (let attempt = 0; attempt < 2; attempt++) {
      clock += 3 * 60_000
      await tickConnectorPolls(pollDeps(), clock)
      for (const id of routines) {
        const jobs = listJobs(db()).filter(job => job.payload.routineId === id)
        expect(jobs.map(job => job.payload.event)).toMatchObject([{ item: 'Listino (+1)', items: [{ id: 'm2' }, { id: 'm3' }] }])
        expect(getSetting(`trigger.seen.${id}`, { ids: [] }).ids).toEqual(['m1', 'm2', 'm3'])
      }
    }
  })

  it('gives the bot everything new in one run, split only when it does not fit', async () => {
    mkPollRoutine({ preset: 'email' })
    const poll = async (messages: unknown[]) => {
      mcpOutput = JSON.stringify({ messages })
      await tickConnectorPolls(pollDeps(), clock += 180000)
      const events = listJobs(db()).map(job => job.payload.event as { title: string; items?: Array<{ id: string }>; data?: { id: string } })
      db().exec('DELETE FROM jobs')
      return events
    }
    const mail = (from: number, to: number, body = '') => Array.from({ length: to - from }, (_, i) => ({ id: `m${from + i}`, subject: `S${from + i}`, body }))
    await poll([])
    const small = await poll(mail(0, 20))
    expect(small).toHaveLength(1)
    expect(small[0]).toMatchObject({ title: 'New emails: 20', items: mail(0, 20) })
    // Nothing is dropped when the messages are long: they take more runs
    const long = await poll(mail(20, 30, 'x'.repeat(3_000)))
    expect(long.length).toBeGreaterThan(1)
    expect(long.length).toBeLessThan(10)
    expect(long.flatMap(e => e.items ?? [e.data!]).map(m => m.id)).toEqual(mail(20, 30).map(m => m.id))
  })

  it.each([false, true])('keeps large pages quiet through rotation and one real addition (email %s)', async email => {
    const id = mkPollRoutine(email ? { preset: 'email' } : {})
    const page = Array.from({ length: 1004 }, (_, n) => ({ id: 'private-id-' + n }))
    const poll = async (messages: typeof page) => {
      mcpOutput = JSON.stringify({ messages })
      await tickConnectorPolls(pollDeps(), clock += 180000)
    }
    await poll(page)
    const saved = getSetting('trigger.seen.' + id, { ids: [] })
    expect(saved.ids).toHaveLength(1000)
    expect(JSON.stringify(saved)).not.toContain('"private-id-0"')
    await poll([...page].reverse())
    await poll([...page, { id: 'added' }, { id: 'added' }])
    await poll(page)
    await poll([{ id: 'added' }, ...page])
    expect(listJobs(db()).map(job => job.payload.event)).toMatchObject([{ data: { id: 'added' } }])
  })

  it('keeps an entire active page above the history budget, then releases absent fingerprints', async () => {
    const id = mkPollRoutine({})
    const page = Array.from({ length: 10003 }, (_, n) => ({ id: 'm' + n }))
    const poll = async (messages: typeof page) => {
      mcpOutput = JSON.stringify({ messages })
      await tickConnectorPolls(pollDeps(), clock += 180000)
    }
    await poll(page)
    await poll([...page].reverse())
    expect(listJobs(db())).toHaveLength(0)
    const saved = () => getSetting('trigger.seen.' + id, { overflow: [] })
    expect(saved().overflow).toHaveLength(9003)
    await poll([{id: 'next'}])
    expect(saved().overflow).toHaveLength(9000)
    expect(listJobs(db())).toHaveLength(1)
  })

  it('survives a short delta between large deliveries without dropping the earlier page', async () => {
    mkPollRoutine({})
    const page = Array.from({ length: 1004 }, (_, n) => ({ id: 'm' + n }))
    for (const messages of [page, [{ id: 'delta' }], page]) {
      mcpOutput = JSON.stringify({ messages })
      await tickConnectorPolls(pollDeps(), clock += 180000)
    }
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ data: { id: 'delta' } }])
  })

  it('retains existing receipts while a page grows across the history limit', async () => {
    const id = mkPollRoutine({})
    const ids = Array.from({length: 1000}, (_, n) => String(n))
    setSetting('trigger.seen.' + id, { primed: true, ids })
    mcpOutput = JSON.stringify({ messages: [...ids, 'next'].map(id => ({ id })) })
    for (let i = 0; i < 3; i++) await tickConnectorPolls(pollDeps(), clock += 180000)
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ data: { id: 'next' } }])
  })

  it('nessun id nuovo → nessun job, nessun secondo evento per lo stesso id', async () => {
    mkPollRoutine({})
    mcpOutput = JSON.stringify({ messages: [{ id: 'm1' }] })
    await tickConnectorPolls(pollDeps(), clock)
    clock += 3 * 60_000
    await tickConnectorPolls(pollDeps(), clock)
    clock += 3 * 60_000
    await tickConnectorPolls(pollDeps(), clock)
    expect(mcpCalls).toHaveLength(3)
    expect(listJobs(db())).toHaveLength(0)
  })

  it('rispetta l\'intervallo: prima dell\'intervalMin non chiama il tool (claim con last_poll)', async () => {
    const id = mkPollRoutine({})
    await tickConnectorPolls(pollDeps(), clock) // prime
    clock += 60_000 // 1 minuto < 2
    await tickConnectorPolls(pollDeps(), clock)
    expect(mcpCalls).toHaveLength(1)
    clock += 2 * 60_000
    await tickConnectorPolls(pollDeps(), clock)
    expect(mcpCalls).toHaveLength(2)
    void id
  })

  it('routine in pausa: nessun poll', async () => {
    const id = mkPollRoutine({})
    db().prepare('UPDATE routines SET enabled = 0 WHERE id = ?').run(id)
    await tickConnectorPolls(pollDeps(), clock)
    expect(mcpCalls).toHaveLength(0)
  })

  it('tool che fallisce: poll silenzioso (nessun job), si riprova al prossimo intervallo', async () => {
    const deps: PollDeps = {
      db: db(), emit: () => undefined, now: () => clock,
      callMcpTool: async () => { throw new Error('connettore needs_auth') }
    }
    mkPollRoutine({})
    await expect(tickConnectorPolls(deps, clock)).resolves.toBeUndefined()
    expect(listJobs(db())).toHaveLength(0)
    // il last_poll è stato registrato: il prossimo tentativo è tra l'intervallo
    clock += 60_000
    await tickConnectorPolls(deps, clock)
    // (nessun crash: il test arriva qui)
  })
})

describe('preset calendar_event: job a start - offsetMinutes', () => {
  it('programma il job N minuti prima dell\'evento, uno per evento nuovo', async () => {
    const start = clock + 5 * 3_600_000 // tra 5 ore
    mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10 })
    mcpOutput = JSON.stringify({
      events: [
        { id: 'e1', summary: 'Standup', start: { dateTime: new Date(start).toISOString() } },
        { id: 'e2', summary: 'Passato', start: { dateTime: new Date(clock - 3_600_000).toISOString() } },
        { id: 'e3', summary: 'Tra due giorni', start: { dateTime: new Date(clock + 50 * 3_600_000).toISOString() } }
      ]
    })
    await tickConnectorPolls(pollDeps(), clock)
    const jobs = listJobs(db())
    // primo poll: prima esecuzione → silenzioso per il preset? NO: gli eventi
    // validi vengono programmati subito (la "prima esecuzione silenziosa" del
    // preset evita solo di ri-programmare eventi già visti)
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.run_at).toBe(start - 10 * 60_000)
    // fase 17c correzioni (D1): titolo inglese + kind/item per la bolla UI
    expect(jobs[0]!.payload.event).toMatchObject({ source: 'calendar_event', kind: 'calendarSoon', item: 'Standup', title: 'Upcoming calendar event: Standup' })
    // al prossimo poll gli stessi eventi NON generano nuovi job
    clock += 3 * 60_000
    await tickConnectorPolls(pollDeps(), clock)
    expect(listJobs(db())).toHaveLength(1)
  })

  it('waits for the reminder window and skips invalid copies without consuming their IDs', async () => {
    mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10 })
    const start = clock + 50 * 3600000
    const event = { id: 'later', start: new Date(start).toISOString() }
    mcpOutput = JSON.stringify({ events: [event] })
    await tickConnectorPolls(pollDeps(), clock)
    expect(listJobs(db())).toHaveLength(0)
    clock += 26 * 3600000
    mcpOutput = JSON.stringify({ events: [event, { id: 'fixed' }, { ...event, id: 'fixed' }] })
    await tickConnectorPolls(pollDeps(), clock)
    await tickConnectorPolls(pollDeps(), clock += 180000)
    expect(listJobs(db()).map(j => j.run_at)).toEqual([start - 600000, start - 600000])
  })

  it('commits scheduled calendar jobs together with their receipts', async () => {
    const id = mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10 })
    const start = new Date(clock + 3600000).toISOString()
    mcpOutput = JSON.stringify({ events: [{id: 'one', start}, {id: 'two', start}] })
    db().exec(`CREATE TEMP TRIGGER fail_seen BEFORE INSERT ON settings WHEN NEW.key='trigger.seen.${id}' BEGIN SELECT RAISE(ABORT,'receipt failure'); END`)
    try {
      await expect(tickConnectorPolls(pollDeps(), clock)).rejects.toThrow('receipt failure')
    } finally { db().exec('DROP TRIGGER fail_seen') }
    expect(listJobs(db())).toHaveLength(0)
    await tickConnectorPolls(pollDeps(), clock += 180000)
    await tickConnectorPolls(pollDeps(), clock += 180000)
    expect(listJobs(db())).toHaveLength(2)
  })

  it('retains scheduled reminders on a large page without consuming future events', async () => {
    mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10 })
    const start = new Date(clock + 3600000).toISOString()
    const events = Array.from({length: 1004}, (_, i) => ({ id: String(i), start }))
    const later = { id: 'later', start: new Date(clock + 25 * 3600000).toISOString() }
    mcpOutput = JSON.stringify({ events: [...events, later] })
    await tickConnectorPolls(pollDeps(), clock)
    mcpOutput = JSON.stringify({ events: [later, ...events.reverse()] })
    await tickConnectorPolls(pollDeps(), clock += 180000)
    expect(db().prepare('SELECT count(*) AS n FROM jobs').get()?.n).toBe(1004)
    await tickConnectorPolls(pollDeps(), clock += 3600000)
    await tickConnectorPolls(pollDeps(), clock += 180000)
    expect(db().prepare('SELECT count(*) AS n FROM jobs').get()?.n).toBe(1005)
  })

  it.each([10, 20])('keeps consumed calendar IDs and pending reminders across key reordering (offset %i)', async offsetMinutes => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const { calendarWatchKey } = await import('../../main/store/delivery')
    const id = mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10,
      args: { query: { zone: 'IT', calendars: ['a', 'b'] } } })
    const trigger = getRoutine(id)!.trigger!
    if (trigger.type !== 'connector_poll') throw Error('missing poll')
    const start = clock + 3600000
    mcpOutput = JSON.stringify({ events: [{ id: 'sent', start: clock + 300000 }, { id: 'next', start }] })
    await tickConnectorPolls(pollDeps(), clock)
    db().prepare("UPDATE jobs SET status='done', attempts=1 WHERE run_at=?").run(clock)
    const original = listJobs(db()).filter(j => j.status === 'queued')
    expect(original).toHaveLength(1)
    const edited = { ...trigger, offsetMinutes, args: { query: { calendars: ['a', 'b'], zone: 'IT' } } }
    updateRoutine(id, { trigger: edited })
    await tickConnectorPolls(pollDeps(), clock += 180000)
    const jobs = listJobs(db())
    expect(jobs).toHaveLength(2)
    const pending = jobs.find(j => j.id === original[0]!.id)!
    expect(pending.run_at).toBe(start - offsetMinutes * 60000)
    expect(pending.payload.calendarWatch).toBe(calendarWatchKey({ ...trigger, offsetMinutes }))
    expect(pending.payload.calendarWatch).toBe(calendarWatchKey(getRoutine(id)!.trigger))
    updateRoutine(id, { trigger: { ...edited, args: { query: { calendars: ['b', 'a'], zone: 'IT' } } } })
    expect(getSetting('trigger.seen.' + id, null)).toBeNull()
    expect(listJobs(db()).find(j => j.id === pending.id)!.payload.calendarWatch).toBeNull()
  })

  it('retimes an unclaimed reminder and never revives one from a replaced source', async () => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10 })
    const trigger = getRoutine(id)!.trigger!
    if (trigger.type !== 'connector_poll') throw Error('missing poll')
    const start = clock + 3600000
    mcpOutput = JSON.stringify({ events: [{id: 'same', start}] })
    await tickConnectorPolls(pollDeps(), clock)
    updateRoutine(id, { trigger: { ...trigger, offsetMinutes: 20 } })
    expect.soft(listJobs(db()).map(j => j.run_at)).toEqual([start - 1200000])
    updateRoutine(id, { trigger: { ...trigger, args: { calendar: 'other' } } })
    await tickConnectorPolls(pollDeps(), clock += 180000)
    updateRoutine(id, { trigger })
    await tickConnectorPolls(pollDeps(), clock += 180000)
    const jobs = listJobs(db())
    expect(jobs).toHaveLength(3)
    expect(jobs.filter(j => j.payload.calendarWatch === null)).toHaveLength(2)
    expect(jobs.filter(j => typeof j.payload.calendarWatch === 'string')).toHaveLength(1)
  })

  it('rolls back reminder and receipt changes if the calendar edit fails', async () => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10 })
    const trigger = getRoutine(id)!.trigger!
    if (trigger.type !== 'connector_poll') throw Error('missing poll')
    mcpOutput = JSON.stringify({ events: [{id: 'same', start: clock + 3600000}] })
    await tickConnectorPolls(pollDeps(), clock)
    const before = listJobs(db())
    db().exec("CREATE TEMP TRIGGER fail_calendar BEFORE UPDATE ON routines BEGIN SELECT RAISE(ABORT,'calendar edit'); END")
    try {
      expect(() => updateRoutine(id, { trigger: { ...trigger, args: { calendar: 'other' } } })).toThrow('calendar edit')
    } finally { db().exec('DROP TRIGGER fail_calendar') }
    expect(listJobs(db())).toEqual(before)
    expect(getSetting('trigger.seen.' + id, {ids:[]} ).ids).toEqual(['same'])
  })

  it('evento con start - offset già passato: il job parte subito (meglio tardi che mai)', async () => {
    mkPollRoutine({ preset: 'calendar_event', idField: 'events[].id', offsetMinutes: 10 })
    const now = clock
    const start = now + 2 * 60_000
    mcpOutput = JSON.stringify({ events: [{ id: 'e9', summary: 'Imminente', start: { dateTime: new Date(start).toISOString() } }] })
    await tickConnectorPolls(pollDeps(), clock)
    const jobs = listJobs(db())
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.run_at).toBe(now) // start-10min è nel passato → ora
  })
})

describe('validazione del trigger alla creazione (routines:create-trigger)', () => {
  const events: SandbotEvent[] = []
  const api: Record<string, (p: unknown[]) => unknown> = buildApiMethods(
    (e) => events.push(e),
    { poke: () => undefined } as unknown as JobWorker
  )

  it('tool non read-only → trigger RIFIUTATO', async () => {
    h.tools = [{ name: 'mcp__gmail__send', description: 'invia', annotations: { readOnlyHint: false } }]
    await expect(
      api['routines:create-trigger']!([AGENT, 'NoRO', 'x', { type: 'connector_poll', connectorId: 'gmail', tool: 'mcp__gmail__send', intervalMin: 5, idField: 'messages[].id' }])
    ).rejects.toThrow('sola lettura')
  })

  it('tool inesistente sul connettore → rifiutato; connettore irraggiungibile → rifiutato', async () => {
    h.tools = [{ name: 'mcp__gmail__search', description: 's', annotations: { readOnlyHint: true } }]
    await expect(
      api['routines:create-trigger']!([AGENT, 'NoTool', 'x', { type: 'connector_poll', connectorId: 'gmail', tool: 'mcp__gmail__altro', intervalMin: 5, idField: 'messages[].id' }])
    ).rejects.toThrow('non disponibile')
    h.unreachable.push('sconosciuto')
    await expect(
      api['routines:create-trigger']!([AGENT, 'NoConn', 'x', { type: 'connector_poll', connectorId: 'sconosciuto', tool: 't', intervalMin: 5, idField: 'messages[].id' }])
    ).rejects.toThrow('non raggiungibile')
  })

  it('trigger valido: routine creata col trigger_json, webhook col token generato', async () => {
    h.tools = [{ name: 'mcp__gmail__search', description: 's', annotations: { readOnlyHint: true } }]
    const created = await api['routines:create-trigger']!([
      AGENT, 'Mail', 'x',
      { type: 'connector_poll', connectorId: 'gmail', tool: 'mcp__gmail__search', intervalMin: 5, idField: 'messages[].id', preset: 'email' },
      'Europe/Rome'
    ]) as { id: number; trigger: RoutineTrigger }
    expect(created.trigger).toMatchObject({ type: 'connector_poll', preset: 'email' })
    const hook = await api['routines:create-trigger']!([AGENT, 'Hook', 'x', { type: 'webhook' }]) as { trigger: RoutineTrigger & { token: string } }
    expect(hook.trigger.token).toMatch(/^[A-Za-z0-9_-]{20,}$/)
  })

  it('fuso orario non valido → rifiutato', async () => {
    await expect(
      api['routines:create-trigger']!([AGENT, 'Tz', 'x', { type: 'presence_return' }, 'Roma/Italia'])
    ).rejects.toThrow('Fuso orario')
  })
})

describe('optional price changes', () => {
  const api = buildApiMethods(() => undefined, { poke: () => undefined } as unknown as JobWorker)
  const trigger = {
    type: 'connector_poll', connectorId: 'gmail', tool: 'mcp__gmail__search',
    intervalMin: 2, idField: 'items[].id', priceWatch: { field: 'price' }
  } as const
  const x = { id: 'X', price: 100, country: 'IT', urgent: true, currency: 'EUR' }
  const poll = async (...items: unknown[]) => {
    mcpOutput = JSON.stringify({ items })
    clock += 180000
    await tickConnectorPolls(pollDeps(), clock)
  }
  const queued = () => listJobs(db()).map(j => j.payload.routineId)

  it('keeps the previous price across key reordering but respects array order and filter changes', async () => {
    const { updateRoutine } = await import('../../main/store/db')
    const watch = { ...trigger, args: { query: { region: 'EU', pages: [1, 2] } },
      priceWatch: { field: 'price', country: 'IT' } }
    const id = mkPollRoutine(watch)
    await poll(x)
    updateRoutine(id, { trigger: { ...watch, args: { query: { pages: [1, 2], region: 'EU' } },
      priceWatch: { country: 'IT', field: 'price' } } })
    await poll({ ...x, price: 105 })
    await poll({ ...x, price: 105 })
    const changed = { ...watch, args: { query: { region: 'EU', pages: [2, 1] } } }
    updateRoutine(id, { trigger: changed })
    await poll({ ...x, price: 99 })
    updateRoutine(id, { trigger: { ...changed, priceWatch: { field: 'price', urgentOnly: true } } })
    await poll({ ...x, price: 77 })
    expect(listJobs(db()).map(job => job.payload.event)).toMatchObject([
      { kind: 'priceChange', data: { previousPrice: 100, price: 105 } }
    ])
  })

  it('separates filters, first readings and legacy new IDs on the same connector', async () => {
    const a = mkPollRoutine({ ...trigger, priceWatch: { field: 'price', country: 'IT' } })
    const b = mkPollRoutine({ ...trigger, priceWatch: { field: 'price', urgentOnly: true } })
    const c = mkPollRoutine({ idField: 'items[].id' })
    await poll(x)
    expect(queued()).toEqual([])
    const next = { ...x, price: 106.5 }
    await poll(next, { ...next, price: '106.50' })
    expect(queued()).toEqual([a, b])
    expect(listJobs(db())[0]!.payload.event).toMatchObject({
      kind: 'priceChange', data: { id: 'X', previousPrice: 100, price: 106.5, currency: 'EUR' }
    })
    await poll(next, { ...next, id: 'Y' })
    expect(queued()).toEqual([a, b, c])
    await poll({ ...x, urgent: false })
    await poll({ ...next, country: 'DE', urgent: false })
    await poll({ ...next, country: 'DE' })
    await poll({ ...x, country: 'DE' })
    expect(queued()).toEqual([a, b, c, a, b])
    expect(getSetting('trigger.price.' + c, null)).toBeNull()
  })

  it.each(['it', ' IT ', 'Italy', 'I1', '  '])('retains the last reliable price when a country filter cannot interpret %j', async country => {
    const id = mkPollRoutine({ ...trigger, priceWatch: { field: 'price', country: 'IT' } })
    const row = (price: string, country = 'IT') => ({ ...x, id: 'BAG-40L', price, country })
    const state = () => getSetting('trigger.price.' + id, null)
    await poll(row('109.99'))
    await poll(row('99.99', country))
    expect(state()).toEqual({ issues: 1, references: [['BAG-40L', 109.99, 'EUR']] })
    expect(queued()).toEqual([])
    await poll(row('99.99'))
    await poll(row('89.99', 'DE'))
    await poll(row('89.99'))
    await poll(row('100.00'))
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([
      { data: { id: 'BAG-40L', previousPrice: 109.99, price: 99.99 } },
      { data: { id: 'BAG-40L', previousPrice: 89.99, price: 100 } }
    ])
  })

  it('leaves watches without a country condition unchanged', async () => {
    const id = mkPollRoutine(trigger)
    await poll(x)
    await poll({ ...x, price: 99.99, country: 'it' })
    expect(queued()).toEqual([id])
  })

  it('preserves previous prices when a page omits articles at capacity', async () => {
    const id = mkPollRoutine(trigger)
    const page = Array.from({ length: 10000 }, (_, i) => ({ id: String(i), price: 100 }))
    const state = () => getSetting('trigger.price.' + id, { references: [], issues: 0 })
    await poll(...page)
    expect(state().references).toHaveLength(10000)
    await poll({ id: 'new', price: 50 })
    expect(state().issues).toBe(1)
    await poll(...page.slice(1), { id: 'new', price: 55 })
    expect(state().issues).toBe(1)
    expect(state().references).toHaveLength(10000)
    await poll({ id: '0', price: 80 })
    expect(state().issues).toBe(0)
    expect(listJobs(db()).map(job => job.payload.event)).toMatchObject([
      { data: { id: '0', previousPrice: 100, price: 80 } }
    ])
  })

  it('rejects incomplete price collections before comparing or priming any branch', async () => {
    const id = mkPollRoutine({ ...trigger, idField: 'pages[].items[].id' })
    const step = async (pages: unknown[]) => {
      clock += 180000
      mcpOutput = JSON.stringify({ pages })
      await tickConnectorPolls(pollDeps(), clock)
      return getSetting('trigger.price.' + id, { references: [], issues: 0 })
    }
    const page = (price: number) => ({ items: [{ ...x, price }] })
    expect(await step([page(90), {}])).toEqual({ references: [], issues: 1 })
    const valid = await step([page(100), { items: [] }])
    expect(valid.issues).toBe(0)
    for (const broken of [{}, { items: null }, { items: {} }]) {
      expect(await step([broken, page(105)])).toEqual({ ...valid, issues: 1 })
    }
    expect(await step([])).toEqual(valid)
    await step([page(110)])
    expect(listJobs(db()).map(job => job.payload.event)).toMatchObject([
      { data: { id: 'X', previousPrice: 100, price: 110 } }
    ])
  })

  it('ignores conflicts in either order, invalid prices and currency changes without losing good rows', async () => {
    const id = mkPollRoutine(trigger)
    const y = { ...x, id: 'Y' }
    await poll(x, y)
    const other = { ...x, price: 90 }
    await poll(other, x, { ...y, price: 0 })
    await poll(x, other)
    for (const price of [null, '', -1, false, '12 EUR']) await poll({ ...x, price })
    await poll({ ...other, currency: 'USD' })
    expect(queued()).toEqual([id])
    const list = () => api['routines:list']!([AGENT]) as Array<{ priceIssues?: number }>
    expect(list()[0]?.priceIssues).toBe(1)
    await poll(other)
    expect(list()[0]?.priceIssues).toBe(0)
    expect(listJobs(db())[1]?.payload.event).toMatchObject({ data: { previousPrice: 100, price: 90 } })
  })

  it('rolls back both jobs and baseline on a failed write, then queues exactly once', async () => {
    const id = mkPollRoutine(trigger)
    await poll(x)
    db().exec(`CREATE TEMP TRIGGER fail_price BEFORE UPDATE ON settings WHEN NEW.key='trigger.price.${id}' BEGIN SELECT RAISE(ABORT,'test failure'); END`)
    try { await expect(poll({ ...x, price: 105 })).rejects.toThrow('test failure') }
    finally { db().exec('DROP TRIGGER fail_price') }
    expect(queued()).toEqual([])
    await poll({ ...x, price: 105 })
    await poll({ ...x, price: 105 })
    expect(queued()).toEqual([id])
  })

  it('discards late replies, keeps state for edits and resets it on source change or deletion', async () => {
    const { updateRoutine, deleteRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine(trigger)
    await poll(x)
    updateRoutine(id, { title: 'Revised', trigger: { ...trigger, intervalMin: 3 } })
    await poll({ ...x, price: 98 })
    expect(queued()).toEqual([id])
    clock += 240000
    await tickConnectorPolls({ ...pollDeps(), callMcpTool: async () => {
      updateRoutine(id, { trigger: { ...trigger, args: { query: 'other' } } })
      return JSON.stringify({ items: [x] })
    } }, clock)
    expect(getSetting('trigger.price.' + id, null)).toBeNull()
    await poll({ ...x, price: 70 })
    expect(queued()).toEqual([id])
    deleteRoutine(id)
    expect(getSetting('trigger.price.' + id, null)).toBeNull()
  })

  it('recognises empty and malformed nested lists without erasing the last reliable price', async () => {
    mkPollRoutine({ ...trigger, idField: 'catalog.items[].id' })
    const step = async (value: unknown) => {
      clock += 180000
      mcpOutput = JSON.stringify(value)
      await tickConnectorPolls(pollDeps(), clock)
      return (api['routines:list']!([AGENT]) as Array<{ priceIssues?: number }>)[0]?.priceIssues
    }
    expect(await step({ catalog: { items: [x] } })).toBe(0)
    expect(await step({ failed: true })).toBe(1)
    expect(await step({ catalog: { items: [] } })).toBe(0)
    expect(await step({ catalog: { items: [{ ...x, price: 99 }] } })).toBe(0)
    expect(queued()).toHaveLength(1)
  })

  it('keeps the original ID history when a user opts in and later opts out', async () => {
    const { updateRoutine } = await import('../../main/store/db')
    const { priceWatch, ...ordinary } = trigger
    const id = mkPollRoutine(ordinary)
    await poll(x)
    clock += 180000
    await tickConnectorPolls({ ...pollDeps(), callMcpTool: async () => {
      updateRoutine(id, { trigger })
      return JSON.stringify({ items: [{ ...x, id: 'late' }] })
    } }, clock)
    await poll(x)
    expect(queued()).toEqual([])
    await poll({ ...x, price: 105 })
    updateRoutine(id, { trigger: ordinary })
    await poll(x)
    expect(queued()).toEqual([id])
    await poll({ ...x, id: 'late' })
    expect(queued()).toEqual([id, id])
    expect(getSetting('trigger.price.' + id, null)).toBeNull()
  })

  it('requires an explicit generic read-only poll and valid field names', async () => {
    const create = (t: unknown) => api['routines:create-trigger']!([AGENT, 'Prices', 'Check', t])
    for (const patch of [{ preset: 'email' }, { priceWatch: { field: 'id' } }, { priceWatch: { field: 'unit', country: 'Italy' } },
      { priceWatch: { field: 'price', urgentOnly: 'false' } }, { idField: 'items.id' }]) {
      await expect(create({ ...trigger, ...patch })).rejects.toThrow()
    }
    await expect(create(trigger)).resolves.toMatchObject({ trigger })
    h.tools[0]!.annotations = { readOnlyHint: false }
    await expect(create(trigger)).rejects.toThrow('sola lettura')
  })
})

describe('optional connector controls', () => {
  const read = async (messages: unknown[], deps = pollDeps()) => {
    mcpOutput = JSON.stringify({messages})
    await tickConnectorPolls(deps, clock += 180000)
  }
  const onlyWhen = {field:'order.status',equals:'PAID'}
  it('distinguishes new stable releases from a prerelease promoted under the same ID', async () => {
    const source = {
      connectorId: 'github', tool: 'mcp__github__list_releases', idField: 'releases[].id',
      onlyWhen: { field: 'prerelease', equals: 'false' }
    }
    mkPollRoutine(source)
    mkPollRoutine({ ...source, stableField: 'prerelease' })
    const page = async (...releases: unknown[]) => {
      mcpOutput = JSON.stringify({ releases })
      await tickConnectorPolls(pollDeps(), clock += 180000)
    }
    const previous = { id: 1, tag_name: 'v1', prerelease: false }
    const preview = { id: 2, tag_name: 'v2-rc', prerelease: true }
    const stable = { id: 3, tag_name: 'v1.1', prerelease: false }
    const promoted = { ...preview, tag_name: 'v2', prerelease: false }
    await page(previous)
    await page(preview, previous)
    expect(listJobs(db())).toHaveLength(0)
    await page(stable, stable, preview)
    await page(promoted, stable)
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ kind: 'newItem', data: stable }])
    await page(promoted, stable)
    await page(promoted, stable)
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([
      { kind: 'newItem', data: stable }, { kind: 'fieldChange', data: { id: '2', field: 'prerelease' } }
    ])
    expect(mcpCalls.every(call => call.tool === source.tool)).toBe(true)
  })
  it.each([true,false])('matches a qualifying duplicate once, regardless of row order (%s)',async reverse=>{
    mkPollRoutine({onlyWhen})
    await read([])
    const paid={id:'A',order:{status:'paid'},title:'paid record'}
    const rows=[{id:'A',order:{status:'unpaid'}},paid,paid]
    await read(reverse ? rows.reverse() : rows)
    await read([paid])
    expect(listJobs(db()).map(j=>j.payload.event)).toMatchObject([{data:paid}])
  })
  it.each([undefined, null, '', false, {}])('does not prime a filtered page with incomplete identity %j', async invalid => {
    const id = mkPollRoutine({ onlyWhen, pauseOnErrors: true })
    const row = (id: unknown) => ({ id, order: { status: 'paid' } })
    await read([row('A'), row(invalid)])
    expect(getSetting('trigger.fail.' + id, 0)).toBe(1)
    expect(getSetting('trigger.seen.' + id, null)).toBeNull()
    await read([row('A'), row('B')])
    expect(getSetting('trigger.fail.' + id, 0)).toBe(0)
    expect(listJobs(db())).toHaveLength(0)
    await read([row('B'), row(0), row(0)])
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ data: { id: 0 } }])
  })

  it('rejects a partial nested snapshot before priming or confirming a change', async () => {
    const id = mkPollRoutine({ onlyWhen, idField: 'folders[].page.messages[].id', pauseOnErrors: true })
    const row = (id: string) => ({ id, order: { status: 'paid' } })
    const folder = (...ids: string[]) => ({ page: { messages: ids.map(row) } })
    const poll = async (...folders: unknown[]) => {
      mcpOutput = JSON.stringify({ folders })
      await tickConnectorPolls(pollDeps(), clock += 180000)
    }
    await poll(folder('a'), { page: {} })
    expect.soft(getSetting('trigger.fail.' + id, 0)).toBe(1)
    await poll(folder('a'), folder('b'))
    expect.soft(listJobs(db())).toHaveLength(0)
    await poll(folder('a', 'c'), { page: null })
    expect.soft(listJobs(db())).toHaveLength(0)
    await poll(folder('a', 'c'), folder('b'))
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ data: row('c') }])
  })
  it('preserves a pending confirmation across equivalent edits only', async () => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ stableField: 'rev', onlyWhen, args: { folder: 'one', page: 1 } })
    const trigger = getRoutine(id)!.trigger!
    if (trigger.type !== 'connector_poll') throw Error('missing poll')
    const row = (rev: string) => [{ id: 'a', rev, order: { status: 'paid' } }]
    await read(row('v1'))
    await read(row('v2'))
    updateRoutine(id, { trigger: { ...trigger, args: { page: 1, folder: 'one' },
      onlyWhen: { ...onlyWhen, equals: ' paid ' } } })
    await read(row('v2'))
    expect(listJobs(db())).toHaveLength(1)
    await read(row('v3'))
    updateRoutine(id, { trigger: { ...trigger, args: { page: 1, folder: 'two' } } })
    await read(row('v3'))
    await read(row('v3'))
    expect(listJobs(db())).toHaveLength(1)
  })

  it('keeps the confirmed field across cadence edits and clears only a paused candidate', async () => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ stableField: 'rev', onlyWhen })
    const trigger = getRoutine(id)!.trigger!
    if (trigger.type !== 'connector_poll') throw Error('missing poll')
    const row = (rev: string) => [{ id: 'a', rev, order: { status: 'paid' } }]
    await read(row('v1'))
    updateRoutine(id, { trigger: { ...trigger, intervalMin: 1 } })
    await read(row('v2'))
    await read(row('v2'))
    expect.soft(listJobs(db())).toHaveLength(1)
    await read(row('v3'))
    updateRoutine(id, { enabled: 0, trigger: { ...trigger, pauseOnErrors: true } })
    updateRoutine(id, { enabled: 1 })
    await read(row('v3'))
    expect.soft(listJobs(db())).toHaveLength(1)
    await read(row('v3'))
    expect(listJobs(db())).toHaveLength(2)
    updateRoutine(id, { trigger: { ...trigger, args: { folder: 'other' } } })
    await read(row('v4'))
    await read(row('v4'))
    expect(listJobs(db())).toHaveLength(2)
  })
  it('evaluates the condition on confirmation and consumes an excluded revision', async () => {
    mkPollRoutine({ stableField: 'rev', onlyWhen })
    const row = (rev: string, status: string) => [{ id: 'A', rev, order: { status } }]
    await read(row('v1', 'paid'))
    await read(row('v2', 'pending'))
    await read(row('v2', 'paid'))
    expect(listJobs(db())).toHaveLength(1)
    await read(row('v3', 'paid'))
    await read(row('v3', 'pending'))
    await read(row('v3', 'paid'))
    await read(row('v3', 'paid'))
    expect(listJobs(db())).toHaveLength(1)
  })
  it.each(['stable', 'price', 'seen'] as const)('rolls back queued changes if the %s snapshot is silently skipped', async kind => {
    const id = mkPollRoutine(kind === 'stable' ? { stableField: 'rev' } :
      kind === 'price' ? { priceWatch: { field: 'price' } } : { onlyWhen })
    const initial = [{ id: 'A', price: 99, rev: 'v1' }]
    const changed = [{ id: kind === 'seen' ? 'B' : 'A', rev: 'v2', price: 100, order: { status: 'paid' } }]
    await read(initial)
    if (kind === 'stable') await read(changed)
    db().exec(`CREATE TEMP TRIGGER skip_state BEFORE UPDATE ON settings WHEN NEW.key='trigger.${kind}.${id}' BEGIN SELECT RAISE(IGNORE); END`)
    try {
      await expect(read(changed)).rejects.toThrow(/poll state/i)
      expect(listJobs(db())).toHaveLength(0)
    } finally { db().exec('DROP TRIGGER skip_state') }
    await read(changed)
    await read(changed)
    expect(listJobs(db())).toHaveLength(1)
  })
  it.each(['error', 'pause', 'retire'])('breaks a pending confirmation after %s even if the reset write is ignored', async mode => {
    const { updateRoutine, pauseRoutinesOfAgent } = await import('../../main/store/db')
    const id = mkPollRoutine({ stableField: 'rev' })
    const next = [{ id: 'A', rev: 'v2' }]
    await read([{ id: 'A', rev: 'v1' }])
    await read(next)
    db().exec(`CREATE TEMP TRIGGER skip_reset BEFORE UPDATE ON settings WHEN NEW.key='trigger.stable.${id}' BEGIN SELECT RAISE(IGNORE); END`)
    try {
      if (mode === 'error') await read([], { ...pollDeps(), callMcpTool: async () => { throw Error('offline') } })
      else if (mode === 'pause') updateRoutine(id, { enabled: 0 })
      else pauseRoutinesOfAgent(AGENT)
    } finally { db().exec('DROP TRIGGER skip_reset') }
    if (mode !== 'error') updateRoutine(id, { enabled: 1 })
    await read(next)
    expect(listJobs(db())).toHaveLength(0)
    await read(next)
    await read(next)
    expect(listJobs(db())).toHaveLength(1)
  })
  it('tracks replacements even after the lifetime number of IDs exceeds the snapshot limit', async () => {
    const id = mkPollRoutine({ stableField: 'rev' })
    const page = Array.from({ length: 10000 }, (_, i) => ({ id: String(i), rev: 1 }))
    await read(page)
    const replacement = (rev: number) => [{ id: 'next', rev }, { id: '0', rev: 2 }]
    await read(replacement(1))
    await read(replacement(2))
    await read(replacement(2))
    await read(replacement(2))
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ item: '0' }, { item: 'next' }])
    expect(getSetting('trigger.stable.' + id, [])).toHaveLength(10000)
  })
  it('does not silently prime a filtered watch from a missing list',async()=>{
    mkPollRoutine({onlyWhen})
    mcpOutput='{"unavailable":true}'
    await tickConnectorPolls(pollDeps(),clock+=180000)
    const paid=(id:string)=>({id,order:{status:'paid'}})
    await read([paid('A')])
    await read([paid('A'),paid('B')])
    expect(listJobs(db()).map(j=>j.payload.event)).toMatchObject([{data:paid('B')}])
  })
  it('does not rotate an unchanged 1,004-row filtered snapshot through the queue',async()=>{
    mkPollRoutine({onlyWhen})
    const page=Array.from({length:1004},(_,i)=>({id:String(i),order:{status:'paid'}}))
    await read(page)
    await read(page)
    await read([...page].reverse())
    expect(listJobs(db())).toHaveLength(0)
    await read([...page,{id:'added',order:{status:'paid'}}])
    await read(page)
    expect(listJobs(db()).map(j=>j.payload.event)).toMatchObject([{data:{id:'added'}}])
  })
  it('primes a new filtered source silently but keeps pending IDs across interval edits', async () => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ onlyWhen })
    const trigger = getRoutine(id)!.trigger!
    if (trigger.type !== 'connector_poll') throw Error('missing poll')
    const paid = (id: string) => ({ id, order: { status: 'paid' } })
    await read([paid('A')])
    const next = { ...trigger, args: { folder: 'second' } }
    updateRoutine(id, { trigger: next })
    await read([paid('B')])
    updateRoutine(id, { trigger: { ...next, intervalMin: 1 } })
    await read([paid('B'), paid('C')])
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ data: paid('C') }])
  })
  it('rejects a stale read even after the watch is resumed during the same call',async()=>{
    const {updateRoutine}=await import('../../main/store/db')
    const id=mkPollRoutine({onlyWhen})
    await read([])
    await read([],{...pollDeps(),callMcpTool:async()=>{
      updateRoutine(id,{enabled:0})
      updateRoutine(id,{enabled:1})
      return JSON.stringify({messages:[{id:'stale',order:{status:'paid'}}]})
    }})
    expect(listJobs(db())).toHaveLength(0)
    await read([{id:'stale',order:{status:'paid'}}])
    expect(listJobs(db())).toHaveLength(1)
  })
  it.each(['file.revision','command.output'])('manual pause breaks a pending confirmation of %s',async stableField=>{
    const {updateRoutine}=await import('../../main/store/db')
    const id=mkPollRoutine({stableField})
    const row=(v:string)=>({id:'B',file:{revision:v},command:{output:v}})
    await read([row('A')])
    await read([row('B')])
    updateRoutine(id,{enabled:0})
    updateRoutine(id,{enabled:1})
    await read([row('B')])
    expect(listJobs(db())).toHaveLength(0)
    await read([row('B')])
    expect(listJobs(db())).toHaveLength(1)
  })
  it('keeps new IDs and their jobs atomic across a failed enqueue',async()=>{
    const id=mkPollRoutine({onlyWhen})
    await read([])
    // Long enough to need two runs
    const page=['A','B','C','D'].map(id=>({id,order:{status:'paid'},body:'x'.repeat(5000)}))
    db().exec("CREATE TEMP TRIGGER fail_second BEFORE INSERT ON jobs WHEN (SELECT count(*) FROM jobs)=1 BEGIN SELECT RAISE(ABORT,'test interruption'); END")
    try { await expect(read(page)).rejects.toThrow('test interruption') }
    finally { db().exec('DROP TRIGGER fail_second') }
    expect(listJobs(db())).toHaveLength(0)
    expect(getSetting('trigger.seen.'+id,{ids:[]}).ids).toEqual([])
    await read(page)
    await read(page)
    expect(listJobs(db())).toHaveLength(2)
  })
  it('skips only an unclaimed poll and processes the missed item once on recovery', async () => {
    const first = mkPollRoutine({ onlyWhen, args: { box: 'first' } })
    const second = mkPollRoutine({ onlyWhen, args: { box: 'second' } })
    await read([])
    mcpCalls.length = 0
    const before = getSetting('trigger.seen.' + first, null)
    const page = [{ id: 'A', order: { status: 'paid' } }]
    db().exec(`CREATE TEMP TRIGGER ignore_poll BEFORE UPDATE OF last_poll ON routines
      WHEN OLD.id = ${first} BEGIN SELECT RAISE(IGNORE); END`)
    try {
      await read(page)
    } finally {
      db().exec('DROP TRIGGER ignore_poll')
    }
    expect(mcpCalls.map(c => c.args)).toEqual([{ box: 'second' }])
    expect(getSetting('trigger.seen.' + first, null)).toEqual(before)
    expect(listJobs(db()).map(j => j.payload.routineId)).toEqual([second])
    await read(page)
    await read(page)
    expect(listJobs(db()).map(j => j.payload.routineId).sort()).toEqual([first, second].sort())
  })

  it('skips a second routine paused while the first connector is running',async()=>{
    const {updateRoutine}=await import('../../main/store/db')
    mkPollRoutine({onlyWhen})
    const second=mkPollRoutine({onlyWhen})
    const callMcpTool=vi.fn(async()=>{updateRoutine(second,{enabled:0});return '{"messages":[]}'})
    await read([],{...pollDeps(),callMcpTool})
    expect(callMcpTool).toHaveBeenCalledOnce()
  })
  it('does not count missing or oversized filtered lists as successful reads',async()=>{
    const id=mkPollRoutine({onlyWhen,pauseOnErrors:true})
    const invalid=Array.from({length:10_001},(_,i)=>({id:String(i)}))
    await read(invalid)
    expect(getSetting('trigger.fail.'+id,0)).toBe(1)
    await read([],{...pollDeps(),callMcpTool:async()=>'{"partial":true}'})
    expect(getSetting('trigger.fail.'+id,0)).toBe(2)
    await read([])
    expect(getSetting('trigger.fail.'+id,0)).toBe(0)
    expect(listJobs(db())).toHaveLength(0)
  })
  it('filters before queueing and advances past excluded items',async()=>{
    mkPollRoutine({onlyWhen})
    await read([])
    await read([{id:'A',order:{status:'paid'}},{id:'B',order:{status:'unpaid'}},{id:'C'}])
    await read([{id:'B',order:{status:'paid'}}])
    expect(listJobs(db()).map(j=>j.payload.event)).toMatchObject([{data:{id:'A'}}])
  })
  it('warns once after three unreadable initial checks without running or pausing the bot', async () => {
    const { getRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ stableField: 'stock', restockWatch: { sku: 'A', unavailable: 'out', available: 'in' } })
    const emit = vi.fn()
    const invalid = () => read([{ id: 'B', stock: 'in' }], { ...pollDeps(), emit })
    await invalid()
    await invalid()
    expect(emit).not.toHaveBeenCalled()
    await invalid()
    await invalid()
    expect(emit).toHaveBeenCalledOnce()
    expect(getRoutine(id)?.enabled).toBe(1)
    await read([{ id: 'A', stock: 'in' }])
    expect(getSetting('trigger.unreadable.' + id, -1)).toBe(0)
    expect(listJobs(db())).toHaveLength(0)
  })
  it('only queues the selected restock and resets the baseline when its mapping changes', async () => {
    const { getRoutine, updateRoutine } = await import('../../main/store/db')
    const restockWatch = { sku: 'A', unavailable: 'out', available: 'in' }
    const id = mkPollRoutine({ stableField: 'stock', restockWatch })
    const check = (stock: string) => read([{ id: 'A', stock }, { id: 'B', stock }])
    for (const stock of ['out','in','unknown','in']) await check(stock)
    expect(listJobs(db())).toHaveLength(0)
    await check('in')
    await check('in')
    expect(listJobs(db()).map(j => j.payload.event)).toMatchObject([{ data: { id: 'A', field: 'stock', available: true } }])
    const trigger = getRoutine(id)!.trigger!
    if (trigger.type !== 'connector_poll') throw Error('missing poll')
    updateRoutine(id, { trigger: { ...trigger, restockWatch: { ...restockWatch, sku: 'B' } } })
    expect(getSetting('trigger.stable.' + id, [])).toEqual([])
  })
  it.each(['file.revision','command.output'])('waits for two consecutive matching readings of %s',async stableField=>{
    const id = mkPollRoutine({stableField,onlyWhen})
    const row = (value:string,status='paid')=>({id:'A',order:{status},file:{revision:value},command:{output:value}})
    await read([row('initial')])
    await read([row('partial')])
    await read([row('replacement')])
    await read([row('replacement'),row('conflict')])
    await read([row('replacement')])
    await read([],{...pollDeps(),callMcpTool:async()=>{throw Error('offline')}})
    await read([row('replacement')])
    expect(listJobs(db())).toHaveLength(0)
    await read([row('replacement')])
    await read([row('replacement')])
    await read([row('hidden','unpaid')])
    await read([row('hidden','unpaid')])
    await read([row('hidden')])
    expect(listJobs(db()).map(j=>j.payload.event)).toEqual([expect.objectContaining({kind:'fieldChange',data:{id:'A',field:stableField}})])
    expect(JSON.stringify(getSetting('trigger.stable.'+id,[]))).not.toContain('hidden')
  })
  it('pauses on five consecutive errors, resumes explicitly, preserves seen history',async()=>{
    const {getRoutine,updateRoutine} = await import('../../main/store/db')
    const id = mkPollRoutine({pauseOnErrors:true})
    const emit = vi.fn()
    const fail = {...pollDeps(),emit,callMcpTool:vi.fn(async()=>{throw Error('synthetic')})}
    for(let i=0;i<4;i++) await read([],fail)
    await read([{id:'A'}])
    for(let i=0;i<4;i++) await read([],fail)
    expect(getRoutine(id)?.enabled).toBe(1)
    await read([],fail)
    await read([],fail)
    expect(getRoutine(id)?.enabled).toBe(0)
    expect(emit).toHaveBeenCalledOnce()
    expect(fail.callMcpTool).toHaveBeenCalledTimes(9)
    updateRoutine(id,{enabled:1})
    await read([],fail)
    expect(getSetting('trigger.fail.'+id,0)).toBe(1)
    await read([{id:'A'},{id:'B'}])
    expect(listJobs(db()).map(j=>j.payload.event)).toMatchObject([{data:{id:'B'}}])
  })
  it('ignores a late result after manual pause',async()=>{
    const {updateRoutine} = await import('../../main/store/db')
    const id=mkPollRoutine({pauseOnErrors:true})
    await read([])
    await read([],{...pollDeps(),callMcpTool:async()=>{updateRoutine(id,{enabled:0});return '{"messages":[{"id":"late"}]}'}})
    expect(listJobs(db())).toHaveLength(0)
  })
  it('runs either timer in the routine zone and collapses simultaneous ticks',async()=>{
    const {tickScheduler} = await import('../scheduler')
    const {nextScheduleRun} = await import('../triggers')
    const trigger = {type:'schedule',kind:'cron',cron:'0 9 * * *',secondCron:'0 9,17 * * *'} as const
    const r = createRoutine(AGENT,'Two','Check',trigger.cron,{trigger,timezone:'Europe/Rome'})
    const nine = Date.parse('2030-01-03T08:00:00Z')
    expect(nextScheduleRun(r,nine-60000)).toBe(nine)
    expect(nextScheduleRun(r,nine)).toBe(nine+8*3600000)
    expect(tickScheduler(db(),()=>{},nine)).toHaveLength(1)
    expect(tickScheduler(db(),()=>{},nine)).toHaveLength(0)
  })
})

describe('agent retirement invalidates connector work', () => {
  it('discards a late price after restoring the bot and explicitly enabling the routine', async () => {
    const { pauseRoutinesOfAgent, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ priceWatch: { field: 'price' } })
    const page = (price: number) => JSON.stringify({ messages: [{ id:'SKU', price }] })
    mcpOutput = page(125)
    await tickConnectorPolls(pollDeps(), clock+=180000)
    await tickConnectorPolls({ ...pollDeps(), callMcpTool: async () => {
      pauseRoutinesOfAgent(AGENT)
      updateRoutine(id, { enabled:1 })
      return page(135)
    } }, clock+=180000)
    expect(listJobs(db())).toHaveLength(0)
    mcpOutput = page(140)
    await tickConnectorPolls(pollDeps(), clock+=180000)
    expect(listJobs(db()).map(j=>j.payload.event)).toMatchObject([{data:{previousPrice:125,price:140}}])
  })

  it('requires two fresh confirmations after an agent pause', async () => {
    const { pauseRoutinesOfAgent, updateRoutine } = await import('../../main/store/db')
    const id = mkPollRoutine({ stableField:'file.revision' })
    const read = async (revision:string) => {
      mcpOutput = JSON.stringify({messages:[{id:'one',file:{revision}}]})
      await tickConnectorPolls(pollDeps(), clock+=180000)
    }
    await read('a')
    await read('b')
    pauseRoutinesOfAgent(AGENT)
    updateRoutine(id,{enabled:1})
    await read('b')
    expect(listJobs(db())).toHaveLength(0)
    await read('b')
    expect(listJobs(db())).toHaveLength(1)
  })
})
