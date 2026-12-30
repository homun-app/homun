// Test del runner dei job: la mappa job → runTurn con la ripresa R1 — al
// primo tentativo l'id dell'entry che apre il turno finisce nel payload
// (payload.entryId); ai tentativi successivi torna indietro come `resume`,
// così il turno riprende dal transcript invece di riscrivere il messaggio.
import { describe, expect, it, beforeEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { JOBS_DDL, enqueueJob, getJobById } from '../../main/store/jobs'
import { SUBAGENTS_DDL } from '../../main/store/subagents'
// fase 16c (C5): lo storico delle esecuzioni delle routine
import { ROUTINE_RUNS_DDL } from '../../main/store/routine-runs'
import { makeJobRunner } from '../run-job'
import type { RunTurnOptions } from '../../main/agent/loop'
import type { SandbotEvent } from '../../shared/types'
import { TEST_TMP_BASE } from '../../test-tmp'

const emit = (_e: SandbotEvent): void => undefined

interface Seen { agentId: string; text: string; images?: string[]; opts: RunTurnOptions }

/** runTurn finto: registra la chiamata e, al primo tentativo (niente resume), registra l'entry. */
function fakeTurn(log: Seen[]) {
  return async (agentId: string, text: string, _emit: typeof emit, images?: string[], opts: RunTurnOptions = {}): Promise<void> => {
    log.push({ agentId, text, images, opts })
    if (!opts.resume) opts.onTurnEntry?.(42)
  }
}

let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(JOBS_DDL)
  db.exec(ROUTINE_RUNS_DDL)
  db.exec('CREATE TABLE entries(id INTEGER PRIMARY KEY, agent_id TEXT, kind TEXT, role TEXT, meta TEXT, created_at INTEGER)')
  db.exec('CREATE TABLE effect_receipts(root INTEGER, operation TEXT, state TEXT, PRIMARY KEY(root, operation))')
  // fase 8: il runner legge titolo e ORIGINE del task (correzione B1) dalla
  // propria connessione
  db.exec("CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, agent_id TEXT, title TEXT, status TEXT DEFAULT 'working', created_at INTEGER, updated_at INTEGER, summary TEXT, untrusted INTEGER DEFAULT 0, automatic INTEGER DEFAULT 0)")
  // fase 18b (H7): il runner legge il modello PROPRIo della routine alla
  // ESECUZIONE (colonne provider_id/model/thinking)
  db.exec(`CREATE TABLE IF NOT EXISTS routines (
    id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id TEXT NOT NULL, title TEXT NOT NULL,
    prompt TEXT NOT NULL, schedule TEXT NOT NULL, enabled INTEGER DEFAULT 1,
    last_run INTEGER, created_at INTEGER, description TEXT DEFAULT '',
    timezone TEXT DEFAULT '', provenance TEXT DEFAULT 'user', trigger_json TEXT,
    paused_for_away INTEGER DEFAULT 0, last_poll INTEGER,
    provider_id TEXT, model TEXT, thinking TEXT
  )`)
})

describe('makeJobRunner: user-message', () => {
  it('primo tentativo: onTurnEntry salva payload.entryId nel job', async () => {
    const job = enqueueJob(db, { agentId: 'a1', kind: 'user-message', payload: { text: 'ciao' }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.agentId).toBe('a1')
    expect(log[0]!.text).toBe('ciao')
    expect(log[0]!.opts.extraMeta).toMatchObject({ queueJobId: job.id })
    expect(log[0]!.opts.source).toBe('user')
    expect(log[0]!.opts.resume).toBeUndefined()
    expect(getJobById(db, job.id)!.payload).toEqual({ text: 'ciao', entryId: 42 })
  })

  it('retry (payload.entryId presente): passa resume al turno', async () => {
    const job = enqueueJob(db, { agentId: 'a1', kind: 'user-message', payload: { text: 'ciao', entryId: 7 }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.resume).toEqual({ entryId: 7 })
    expect(getJobById(db, job.id)!.payload).toEqual({ text: 'ciao', entryId: 7 })
  })

  it('le immagini viaggiano fino a runTurn', async () => {
    const job = enqueueJob(db, { agentId: 'a1', kind: 'user-message', payload: { text: 'guarda', images: ['AAAA'] }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.images).toEqual(['AAAA'])
  })

  // fase 7: i payload speciali del sistema mappano sulle opzioni del turno
  it('kickstart TEMPLATE_IMPORT: initiator ed extraMeta (templateName) arrivano a runTurn', async () => {
    const job = enqueueJob(db, {
      agentId: 'a1', kind: 'user-message',
      payload: { text: 'configurati', initiator: 'TEMPLATE_IMPORT', extraMeta: { templateName: 'Gestore della posta in arrivo' } },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.initiator).toBe('TEMPLATE_IMPORT')
    expect(log[0]!.opts.extraMeta).toEqual({ templateName: 'Gestore della posta in arrivo' })
    expect(log[0]!.opts.agentMessage).toBeUndefined()
  })

  it('messaggio di un altro bot (initiator AGENT): fromAgentId/fromAgentName/hop diventano opts.agentMessage', async () => {
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'user-message',
      payload: { text: '<messaggio_da_agente nome="X">ciao</messaggio_da_agente>', initiator: 'AGENT', fromAgentId: 'a1', fromAgentName: 'Bot', toAgentId: 'a2', hop: 2 },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.initiator).toBe('AGENT')
    expect(log[0]!.opts.agentMessage).toEqual({ fromAgentId: 'a1', fromAgentName: 'Bot', hop: 2 })
  })

  // correzione A3: l'automaticità della catena viaggia nel payload e sopravvive alla ripresa
  it('payload automatic (catena partita da un turno automatico) → opts.automatic, anche in ripresa', async () => {
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'user-message',
      payload: {
        text: '<messaggio_da_agente nome="Bot">ciao</messaggio_da_agente>', initiator: 'AGENT',
        fromAgentId: 'a1', fromAgentName: 'Bot', toAgentId: 'a2', hop: 1, automatic: true, entryId: 9
      },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.automatic).toBe(true)
    expect(log[0]!.opts.resume).toEqual({ entryId: 9 })
    expect(log[0]!.opts.agentMessage).toEqual({ fromAgentId: 'a1', fromAgentName: 'Bot', hop: 1 })
  })

  it('senza payload automatic la catena resta immediata (nessuna opts.automatic)', async () => {
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'user-message',
      payload: { text: 'ciao', initiator: 'AGENT', fromAgentId: 'a1', fromAgentName: 'Bot', toAgentId: 'a2', hop: 1 },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.automatic).toBeUndefined()
  })
})

describe('makeJobRunner: task-run (fase 8, §3bis L7)', () => {
  it('il brief apre il turno con l\'identità del task (id per update_task), taskId e respondedTo passati', async () => {
    db.prepare("INSERT INTO tasks(id, agent_id, title) VALUES(7, 'a3', 'Verifica controlli')").run()
    const job = enqueueJob(db, {
      agentId: 'a3', kind: 'task-run',
      payload: { taskId: 7, brief: 'fai la verifica', respondedTo: 55 },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    // il modello del task sa chi è e come chiudersi (contesto separato)
    expect(log[0]!.text).toBe('[task no. 7 "Verifica controlli" — to close it: update_task with id 7]\nfai la verifica')
    expect(log[0]!.opts).toMatchObject({ source: 'user', taskId: 7, respondedTo: 55 })
    // niente origine sulla riga: nessun flag (turno utente ordinario)
    expect(log[0]!.opts.untrusted).toBeUndefined()
    expect(log[0]!.opts.automatic).toBeUndefined()
  })

  it('correzione B1: origine del task (untrusted/automatic) propagata a OGNI turno, continuazioni incluse', async () => {
    // task nato da un turno AGENT (untrusted) e da una routine (automatic)
    db.prepare("INSERT INTO tasks(id, agent_id, title, untrusted, automatic) VALUES(8, 'a3', 'Analisi posta', 1, 1)").run()
    for (const payload of [{ taskId: 8, brief: 'analizza' }, { taskId: 8, brief: 'si, procedi', respondedTo: 12 }]) {
      const job = enqueueJob(db, { agentId: 'a3', kind: 'task-run', payload, runAt: 0, now: 0 })!
      const log: Seen[] = []
      await makeJobRunner(db, fakeTurn(log))(job, emit)
      expect(log[0]!.opts).toMatchObject({ taskId: 8, untrusted: true, automatic: true, source: 'user' })
    }
  })

  it('correzione B1: il TASK_DONE eredita origine e automaticità dal payload del job', async () => {
    const job = enqueueJob(db, {
      agentId: 'a3', kind: 'user-message',
      payload: {
        text: '<task_done title="X" id="8" esito="done">ok</task_done>',
        initiator: 'TASK_DONE',
        automatic: true,
        untrusted: true,
        entryId: 4
      },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts).toMatchObject({ initiator: 'TASK_DONE', automatic: true, untrusted: true })
  })

  it('task senza riga (eliminato): il prefisso resta senza titolo', async () => {
    const job = enqueueJob(db, {
      agentId: 'a3', kind: 'task-run',
      payload: { taskId: 99, brief: 'b' },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.text).toBe('[task no. 99 — to close it: update_task with id 99]\nb')
  })
})

describe('queued automatic routines', () => {
  it.each([
    ['FINISHED', 'ok', null],
    ['AWAITING_USER', 'input_requested', null],
    ['STOPPED', 'failed', 'rate-limit'],
    ['open', 'cancelled', 'cancelled']
  ])('preserves recorded results across a pause before recovery (%s)', async (turnEnd, outcome, reason) => {
    const { enqueueRoutineRun } = await import('../scheduler')
    const { JobWorker } = await import('../worker')
    const now = Date.now()
    const routine = { id: 1, agent_id: 'a2', title: 'Monitor', prompt: 'Check', schedule: '0 9 * * *', timezone: 'UTC', trigger: null }
    const job = enqueueRoutineRun(db, routine, now)!
    db.exec(`INSERT INTO routines(id,agent_id,title,prompt,schedule,timezone,enabled)
      VALUES(1,'a2','Monitor','Check','0 9 * * *','UTC',0)`)
    db.prepare("UPDATE jobs SET payload_json=json_set(payload_json,'$.entryId',1) WHERE id=?").run(job.id)
    const add = db.prepare("INSERT INTO entries(agent_id,kind,role,meta) VALUES('a2',?,?,?)")
    add.run('message', 'user', JSON.stringify({ initiator: 'ROUTINE', routineTitle: 'Monitor' }))
    if (turnEnd === 'FINISHED') db.exec("INSERT INTO effect_receipts VALUES(1,'delivery','confirmed')")
    if (turnEnd !== 'open') add.run('event', 'system', JSON.stringify({ turnEnd, stopReason: turnEnd === 'STOPPED' ? 'rate-limit' : null }))
    const log: Seen[] = []
    for (const enabled of [0, 1]) {
      db.prepare('UPDATE routines SET enabled=? WHERE id=1').run(enabled)
      const worker = new JobWorker(db, { now: () => now + enabled * 100000, runJob: makeJobRunner(db, fakeTurn(log)) }, emit)
      worker.tick()
      await worker.drain()
      expect(log).toHaveLength(0)
      expect(db.prepare('SELECT outcome,reason FROM routine_runs').all()).toEqual([{ outcome, reason }])
    }
  })

  it.each(['paused', 'deleted', 'prompt', 'owner', 'source', 'filter', 'interval', 'presence', 'timezone',
    'legacy cron', 'clock', 'unchanged', 'manual', 'unverified', 'resume'])('rechecks %s at dispatch', async scenario => {
    const { enqueueRoutineRun } = await import('../scheduler')
    const { JobWorker } = await import('../worker')
    const now = Date.now()
    const poll = { type: 'connector_poll', connectorId: 'private-test', tool: 'mcp__test__list',
      args: { folder: 'private-test' }, idField: 'items[].id', intervalMin: 5 } as const
    const cron = ['timezone', 'legacy cron', 'clock'].includes(scenario)
    const trigger = scenario === 'presence' ? { type: 'presence_return' } as const
      : scenario === 'legacy cron' ? null : cron ? { type: 'schedule', kind: 'cron', cron: '0 9 * * *' } as const : poll
    const routine = { id: 1, agent_id: 'a2', title: 'Monitor', prompt: 'Check', trigger, schedule: '0 9 * * *', timezone: 'Europe/Rome' }
    const event = cron ? undefined : { source: scenario === 'presence' ? 'presence_return' as const : 'connector_poll' as const,
      title: 'Check', at: now - 86400000 }
    const job = scenario === 'manual'
      ? enqueueJob(db, { agentId:'a2', kind:'routine-run', payload:{routineId:1, title:'Manual', prompt:'Check'}, runAt:now, now })!
      : enqueueRoutineRun(db, routine, now, event)!
    expect(JSON.stringify(job.payload)).not.toContain('private-test')
    const next = scenario === 'source' ? { ...poll, args: { folder: 'other' } }
      : scenario === 'interval' ? { ...poll, intervalMin: 10 }
      : scenario === 'filter' ? { ...poll, onlyWhen: { field: 'status', equals: 'open' } }
      : scenario === 'presence' ? poll : scenario === 'clock' ? { ...trigger, cron: '0 8 * * *' } : trigger
    if (scenario !== 'deleted') db.prepare(`INSERT INTO routines(id,agent_id,title,prompt,schedule,timezone,enabled,trigger_json)
      VALUES(1,?,'Monitor',?,?,?,?,?)`).run(scenario === 'owner' ? 'other' : 'a2', scenario === 'prompt' ? 'New' : 'Check',
      scenario === 'legacy cron' ? '0 8 * * *' : routine.schedule, scenario === 'timezone' ? 'UTC' : routine.timezone,
      ['paused','manual','unverified'].includes(scenario) ? 0 : 1, next ? JSON.stringify(next) : null)
    if (['unverified', 'resume'].includes(scenario)) {
      db.prepare("UPDATE jobs SET payload_json=json_set(payload_json,'$.entryId',61) WHERE id=?").run(job.id)
      if (scenario === 'unverified') db.exec("INSERT INTO effect_receipts VALUES(61,'delivery','uncertain')")
    }
    const log: Seen[] = []
    const worker = new JobWorker(db, { now: () => now, runJob: makeJobRunner(db, fakeTurn(log)) }, emit)
    worker.tick()
    await worker.drain()
    const allowed = ['interval', 'unchanged', 'manual', 'resume'].includes(scenario)
    expect(log).toHaveLength(allowed ? 1 : 0)
    if (scenario === 'resume') expect(log[0]?.opts.resume?.entryId).toBe(61)
    expect(db.prepare('SELECT outcome,reason FROM routine_runs').all()).toMatchObject([
      scenario === 'unverified' ? { outcome:'failed', reason:'unverified' }
        : allowed ? { outcome:'ok' } : { outcome:'cancelled', reason:'cancelled' }
    ])
  })
})

describe('queued calendar reminders', () => {
  it.each(['paused', 'deleted', 'prompt', 'source', 'offset', 'converted', 'expired', 'late zero',
    'on time', 'zero', 'interval', 'legacy', 'unverified'])('checks %s at dispatch', async scenario => {
    const { enqueueRoutineRun } = await import('../scheduler')
    const { JobWorker } = await import('../worker')
    const now = Date.now()
    const offsetMinutes = ['late zero', 'zero'].includes(scenario) ? 0 : 10
    const start = now + (scenario === 'expired' || scenario === 'late zero' ? -120000 : offsetMinutes ? 300000 : -1000)
    const trigger = { type: 'connector_poll', preset: 'calendar_event', connectorId: 'calendar',
      tool: 'mcp__calendar__events', args: { calendar: 'private-test' }, idField: 'events[].id', intervalMin: 5, offsetMinutes } as const
    const routine = { id: 1, agent_id: 'a2', title: 'Calendar', prompt: 'Prepare notes', trigger }
    const event = { source: 'calendar_event', kind: 'calendarSoon', title: 'Meeting', at: start, data: { id: 'm1' } } as const
    const job = scenario === 'legacy'
      ? enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: { routineId: 1, title: routine.title, prompt: routine.prompt, event }, runAt: now, now })!
      : enqueueRoutineRun(db, routine, now - 3600000, event, start - offsetMinutes * 60000)!
    expect(JSON.stringify(job.payload)).not.toContain('private-test')
    const current = scenario === 'converted' ? { type: 'schedule' }
      : scenario === 'source' ? { ...trigger, args: { calendar: 'other' } }
      : scenario === 'offset' ? { ...trigger, offsetMinutes: 20 }
      : scenario === 'interval' ? { ...trigger, intervalMin: 15 } : trigger
    if (scenario !== 'deleted') db.prepare(`INSERT INTO routines(id,agent_id,title,prompt,schedule,enabled,trigger_json)
      VALUES(1,'a2','Calendar',?,'',?,?)`).run(scenario === 'prompt' ? 'Other' : routine.prompt,
      scenario === 'paused' || scenario === 'unverified' ? 0 : 1, JSON.stringify(current))
    if (scenario === 'unverified') {
      db.prepare("UPDATE jobs SET payload_json=json_set(payload_json,'$.entryId',61) WHERE id=?").run(job.id)
      db.exec("INSERT INTO effect_receipts VALUES(61,'delivery','uncertain')")
    }
    const log: Seen[] = []
    const worker = new JobWorker(db, { now: () => now, runJob: makeJobRunner(db, fakeTurn(log)) }, emit)
    worker.tick()
    await worker.drain()
    const allowed = ['on time', 'zero', 'interval', 'legacy'].includes(scenario)
    expect(log).toHaveLength(allowed ? 1 : 0)
    expect(getJobById(db, job.id)?.status).toBe(scenario === 'unverified' ? 'failed' : 'done')
    expect(db.prepare('SELECT outcome,reason FROM routine_runs').all()).toMatchObject([
      scenario === 'unverified' ? { outcome: 'failed', reason: 'unverified' }
        : allowed ? { outcome: 'ok' } : { outcome: 'cancelled', reason: 'cancelled' }
    ])
  })
})

describe('makeJobRunner: routine-run', () => {
  it('prompt della routine con source/title, ripresa inclusa', async () => {
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'routine-run',
      payload: { routineId: 3, title: 'Backup', prompt: 'fai il backup', entryId: 9 },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.text).toBe('[recurring routine: Backup] fai il backup')
    expect(log[0]!.opts.source).toBe('routine')
    expect(log[0]!.opts.title).toBe('Backup')
    // M2 (fase 0.3.1001): il turno di routine porta initiator 'ROUTINE' — in
    // chat è una riga di sistema, mai un fumetto dell'utente
    expect(log[0]!.opts.initiator).toBe('ROUTINE')
    expect(log[0]!.opts.resume).toEqual({ entryId: 9 })
    // fase 17c (C2): l'apertura della routine a schedule ha la sua bolla UI;
    // M2: meta.routineTitle per la riga «⏱ Routine «Backup»»
    expect(log[0]!.opts.extraMeta).toEqual({
      ui: { id: 'open.routine', values: { title: 'Backup', prompt: 'fai il backup' } },
      routineTitle: 'Backup'
    })
  })

  // fase 17c correzioni (D1): l'apertura con evento ha la bolla UI open.triggerEvent
  it('apertura con evento (payload nuovo): meta.ui open.triggerEvent con kind e item; externalEvent', async () => {
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'routine-run',
      payload: {
        routineId: 5, title: 'Posta', prompt: 'controlla la posta',
        event: { source: 'connector_poll', kind: 'newEmail', item: 'Fattura', title: 'New email: Fattura', data: { id: 'm1' }, at: 1 }
      },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    // il modello legge il blocco <evento> con il titolo inglese
    expect(log[0]!.text).toContain('[routine "Posta": New email: Fattura]')
    expect(log[0]!.text).toContain('<evento>')
    expect(log[0]!.opts.externalEvent).toBe(true)
    // la bolla UI dice cosa è arrivato: il blocco grezzo NON è la bolla
    expect(log[0]!.opts.extraMeta).toEqual({
      ui: { id: 'open.triggerEvent', values: { title: 'Posta', kind: 'newEmail', item: 'Fattura', withItem: 'yes' } },
      routineTitle: 'Posta'
    })
  })

  it('apertura con evento senza item: withItem no', async () => {
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'routine-run',
      payload: {
        routineId: 6, title: 'Rientri', prompt: 'riassumi',
        event: { source: 'presence_return', kind: 'presenceReturn', title: 'The user just came back to the computer', at: 2 }
      },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.extraMeta).toEqual({
      ui: { id: 'open.triggerEvent', values: { title: 'Rientri', kind: 'presenceReturn', withItem: 'no' } },
      routineTitle: 'Rientri'
    })
  })

  it.each(['paused', 'signed', 'deleted'])('cancels legacy webhook jobs after %s', async state => {
    if (state !== 'deleted') {
      db.prepare(`INSERT INTO routines(id,agent_id,title,prompt,schedule,enabled,trigger_json)
        VALUES(7,'a2','Legacy','p','',?,?)`).run(state === 'paused' ? 0 : 1,
          JSON.stringify({ type: 'webhook', token: 'local', githubSigned: state === 'signed' }))
    }
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'routine-run', runAt: 0, now: 0,
      payload: { routineId: 7, title: 'Legacy', prompt: 'p', event: { source: 'webhook', title: 'Legacy', data: {}, at: 3 } }
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log).toHaveLength(0)
  })

  // job già in coda col payload vecchio (17b): niente meta.ui, content com'è
  it('apertura con evento SENZA kind (payload vecchio): nessun meta.ui, il content grezzo resta la bolla', async () => {
    db.prepare(`INSERT INTO routines(id,agent_id,title,prompt,schedule,trigger_json)
      VALUES(7,'a2','Vecchia','p','',?)`).run(JSON.stringify({ type: 'webhook', token: 'local' }))
    const job = enqueueJob(db, {
      agentId: 'a2', kind: 'routine-run',
      payload: {
        routineId: 7, title: 'Vecchia', prompt: 'p',
        event: { source: 'webhook', title: 'Webhook ricevuto', data: { a: 1 }, at: 3 }
      },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.text).toContain('[routine "Vecchia": Webhook ricevuto]')
    expect(log[0]!.opts.externalEvent).toBe(true)
    // niente meta.ui (payload vecchio), ma M2 porta comunque initiator e titolo
    expect(log[0]!.opts.initiator).toBe('ROUTINE')
    expect(log[0]!.opts.extraMeta).toEqual({ routineTitle: 'Vecchia' })
  })
})

// ---- fase 12 (punti 3-4): il job subagent-run apre il turno del FIGLIO ----

describe('makeJobRunner: subagent-run', () => {
  beforeEach(() => {
    db.exec('CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, name TEXT, description TEXT DEFAULT "", provider_id TEXT, model TEXT, status TEXT DEFAULT "offline", unread INTEGER DEFAULT 0, created_at INTEGER, parent_id TEXT)')
    // il DDL VERO dello store (correzione J2: la colonna del sigillo compresa)
    db.exec(SUBAGENTS_DDL)
    db.prepare('INSERT INTO agents(id, name) VALUES(?, ?)').run('agent_p', 'Padre')
    db.prepare(`INSERT INTO subagents(id, parent_id, batch_id, title, brief, status, created_at, deadline_at)
      VALUES('sub_k1', 'agent_p', 'b1', 'Ricerca', 'il brief', 'queued', 1, 999)`).run()
  })

  it.each(['foreign mission', 'different child', 'stopped-loop'])('skips a stale child job (%s)', async reason => {
    if (reason === 'foreign mission') db.prepare('UPDATE subagents SET mission_root=615').run()
    if (reason === 'stopped-loop') db.prepare("UPDATE subagents SET status='stopped-loop'").run()
    const job = enqueueJob(db, {
      agentId: reason === 'different child' ? 'sub_other' : 'sub_k1', kind: 'subagent-run',
      payload: { subagentId: 'sub_k1', first: true }, runAt: 0, now: 0
    })
    if (!job) throw new Error('Expected a queued child job')
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log).toHaveLength(0)
    expect(db.prepare('SELECT started_at FROM subagents').get()?.started_at).toBeNull()
  })

  it('primo job: apre col BRIEF (blocco <brief>), segna running/started_at e passa subagent/untrusted/automatic', async () => {
    const job = enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', first: true }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.agentId).toBe('sub_k1')
    expect(log[0]!.text).toContain('<brief titolo="Ricerca">')
    expect(log[0]!.text).toContain('il brief')
    expect(log[0]!.text).toContain('wake_parent')
    expect(log[0]!.opts.source).toBe('user')
    expect(log[0]!.opts.subagent).toEqual({ id: 'sub_k1', parentId: 'agent_p' })
    expect(log[0]!.opts.onTurnEntry).toBeTruthy()
    // riga → running con started_at
    const row = db.prepare('SELECT status, started_at FROM subagents WHERE id = ?').get('sub_k1') as { status: string; started_at: number }
    expect(row.status).toBe('running')
    expect(row.started_at).not.toBeNull()
    // R1: l'entry del turno finisce nel payload
    expect(getJobById(db, job.id)!.payload).toMatchObject({ subagentId: 'sub_k1', entryId: 42 })
  })

  it('eredità: untrusted/automatic della riga arrivano al turno del figlio', async () => {
    db.prepare("UPDATE subagents SET status = 'queued', untrusted = 1, automatic = 1 WHERE id = 'sub_k1'").run()
    const job = enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', first: true }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.untrusted).toBe(true)
    expect(log[0]!.opts.automatic).toBe(true)
  })

  it('messaggio del padre: blocco <messaggio_dal_padre> col nome del padre', async () => {
    const job = enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', message: 'aggiungi i prezzi' }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.text).toContain('<messaggio_dal_padre nome="Padre">')
    expect(log[0]!.text).toContain('aggiungi i prezzi')
  })

  it('figlio già TERMINALE (stop/scadenza prima del job): non parte', async () => {
    db.prepare("UPDATE subagents SET status = 'stopped' WHERE id = 'sub_k1'").run()
    const job = enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', first: true }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log).toHaveLength(0)
  })

  it('a message that arrives after the last step opens the work again, as a batch of its own', async () => {
    db.prepare("UPDATE subagents SET status = 'done', woken = 1 WHERE id = 'sub_k1'").run()
    const job = enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', message: 'anche i prezzi' }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.text).toContain('anche i prezzi')
    const row = db.prepare('SELECT status, batch_id, woken, sealed FROM subagents WHERE id = ?').get('sub_k1') as Record<string, unknown>
    expect(row).toMatchObject({ status: 'running', woken: 0, sealed: 1 })
    expect(row.batch_id).not.toBe('b1')
  })

  it('a message left behind does not start again after the person pressed Stop in the chat, and keeps the mark of outside content', async () => {
    const left = (at: number) => enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', message: 'anche i prezzi', contaminated: true }, runAt: 0, now: at })!
    const parent = (db.prepare("SELECT parent_id FROM subagents WHERE id = 'sub_k1'").get() as { parent_id: string }).parent_id
    db.prepare("INSERT INTO entries(agent_id, kind, role, meta, created_at) VALUES (?, 'event', 'system', ?, 50)").run(parent, JSON.stringify({ turnEnd: 'STOPPED', stopReason: 'interrupt', stoppedByUser: true }))
    db.prepare("UPDATE subagents SET status = 'done', woken = 1 WHERE id = 'sub_k1'").run()
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(left(40), emit)
    expect(log).toHaveLength(0)
    await makeJobRunner(db, fakeTurn(log))(left(60), emit)
    expect(log).toHaveLength(1)
    expect(log[0]!.opts).toMatchObject({ contaminated: true })
  })

  it('a message does not open again a work the person stopped', async () => {
    db.prepare("UPDATE subagents SET status = 'stopped' WHERE id = 'sub_k1'").run()
    const job = enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', message: 'anche i prezzi' }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log).toHaveLength(0)
  })

  it('ripresa R1: payload.entryId → resume, senza riscrivere il brief', async () => {
    const job = enqueueJob(db, { agentId: 'sub_k1', kind: 'subagent-run', payload: { subagentId: 'sub_k1', first: true, entryId: 7 }, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.resume).toEqual({ entryId: 7 })
    expect(log[0]!.text).toContain('<brief')
  })

  it('user-message con contaminated (risveglio SUBAGENTS_DONE): il turno del padre PARTE contaminato', async () => {
    const job = enqueueJob(db, {
      agentId: 'agent_p', kind: 'user-message',
      payload: { text: '<risultati_sottoagenti>…', initiator: 'SUBAGENTS_DONE', contaminated: true },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.contaminated).toBe(true)
    expect(log[0]!.opts.initiator).toBe('SUBAGENTS_DONE')
  })

  it('task-run (risveglio nel task): brief = risultati, bandiere del payload rispettate', async () => {
    db.prepare("INSERT INTO tasks(id, agent_id, title) VALUES(3, 'agent_p', 'Confronto')").run()
    const job = enqueueJob(db, {
      agentId: 'agent_p', kind: 'task-run',
      payload: { taskId: 3, brief: '<risultati_sottoagenti>…', contaminated: true, automatic: true },
      runAt: 0, now: 0
    })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.taskId).toBe(3)
    expect(log[0]!.text).toContain('[task no. 3 "Confronto"')
    expect(log[0]!.opts.contaminated).toBe(true)
    expect(log[0]!.opts.automatic).toBe(true)
  })
})

describe('makeJobRunner: routine-run con modello proprio (fase 18b, H7)', () => {
  // X1: 'a2' è una riga di routine senza agents rimossi — il job nasce sempre
  const routineJob = (routineId: number) =>
    enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: { routineId, title: 'T', prompt: 'p' }, runAt: 0, now: 0 })!

  it('la riga con provider_id+model passa la route a runTurn (ALL\'ESECUZIONE, non all\'accodamento)', async () => {
    const r = db.prepare('INSERT INTO routines(agent_id, title, prompt, schedule, created_at, provider_id, model, thinking) VALUES(?,?,?,?,?,?,?,?)')
      .run('a2', 'T', 'p', '', 1, 'prov2', 'm-routine', 'high')
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(routineJob(Number(r.lastInsertRowid)), emit)
    expect(log[0]!.opts.route).toEqual({ providerId: 'prov2', model: 'm-routine', thinking: 'high' })
  })

  it('riga senza modello proprio: NESSUNA route (quella del bot)', async () => {
    const r = db.prepare('INSERT INTO routines(agent_id, title, prompt, schedule, created_at) VALUES(?,?,?,?,?)')
      .run('a2', 'T', 'p', '', 1)
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(routineJob(Number(r.lastInsertRowid)), emit)
    expect(log[0]!.opts.route).toBeUndefined()
  })

  it('il modello si legge alla ESECUZIONE: la riga cambia tra accodamento e giro del job', async () => {
    const r = db.prepare('INSERT INTO routines(agent_id, title, prompt, schedule, created_at) VALUES(?,?,?,?,?)')
      .run('a2', 'T', 'p', '', 1)
    const id = Number(r.lastInsertRowid)
    const job = routineJob(id)
    // DOPO l'accodamento la routine riceve un modello proprio
    db.prepare('UPDATE routines SET provider_id = ?, model = ? WHERE id = ?').run('prov9', 'm-tardi', id)
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log[0]!.opts.route).toEqual({ providerId: 'prov9', model: 'm-tardi' })
  })
})

// fase memoria-engramma (M1): embedPending in fondo alla coda — il job
// memory-embed NON apre un turno (niente runTurn) e non cade nel ramo delle
// routine: incorpora le note pendenti, solo se il modello c'è
describe('makeJobRunner: memory-embed', () => {
  it('non chiama runTurn e non apre una riga di routine', async () => {
    const job = enqueueJob(db, { agentId: 'a1', kind: 'memory-embed', payload: {}, runAt: 0, now: 0 })!
    const log: Seen[] = []
    await makeJobRunner(db, fakeTurn(log))(job, emit)
    expect(log).toEqual([])
    const runs = db.prepare('SELECT COUNT(*) AS n FROM routine_runs').get() as { n: number }
    expect(runs.n).toBe(0)
  })
})

// fase memoria-engramma (M5): l'indicizzazione della storia è un job della
// coda (asincrona, dopo il turno) e l'indicizzazione iniziale delle
// conversazioni esistenti dice il suo avanzamento all'interfaccia
describe('makeJobRunner: memory-index-story e memory-story-backfill', () => {
  it('memory-index-story indicizza il messaggio nella cella storia, senza aprire turni', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-runjob-story-'))
    const e = await import('../../main/memory/engine')
    await e.openMemoryEngine({ dataDir: dir })
    try {
      // correzioni C1: il payload è SOLO { entryId }; testo e kind li legge
      // il job dall'entry del DB (isConversationEntry)
      const { setDataDir, appendEntry } = await import('../../main/store/db')
      setDataDir(dir)
      const entry = appendEntry({ agentId: 'a1', kind: 'message', role: 'user', content: 'la cena è alle otto' })
      const job = enqueueJob(db, { agentId: 'a1', kind: 'memory-index-story', payload: { entryId: entry.id }, runAt: 0, now: 0 })!
      const log: Seen[] = []
      await makeJobRunner(db, fakeTurn(log))(job, emit)
      expect(log).toEqual([])
      const { searchHistory } = await import('../../main/memory/history-store')
      expect((await searchHistory('cena otto', 'a1')).length).toBe(1)
      // un entry SPARITO non indicizza nulla, e il job non è un errore
      const gone = enqueueJob(db, { agentId: 'a1', kind: 'memory-index-story', payload: { entryId: 999_999 }, runAt: 0, now: 0 })!
      await makeJobRunner(db, fakeTurn(log))(gone, emit)
      expect((await searchHistory('cena otto', 'a1')).length).toBe(1)
    } finally {
      await e.closeMemoryEngine()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('memory-story-backfill emette l\'avanzamento (evento memory, fase story-backfill)', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-runjob-backfill-'))
    const store = await import('../../main/store/db')
    store.setDataDir(dir)
    const e = await import('../../main/memory/engine')
    await e.openMemoryEngine({ dataDir: dir })
    try {
      const a = store.createAgent('Storico')
      store.appendEntry({ agentId: a.id, kind: 'message', role: 'user', content: 'messaggio vecchio da indicizzare' })
      const events: Array<{ type: string; phase?: string; done?: number; total?: number }> = []
      const job = enqueueJob(db, { agentId: a.id, kind: 'memory-story-backfill', payload: {}, runAt: 0, now: 0 })!
      await makeJobRunner(db, fakeTurn([]))(job, (ev) => { events.push(ev as never) })
      const progress = events.filter((ev) => ev.type === 'memory' && ev.phase === 'story-backfill')
      expect(progress.at(-1)).toMatchObject({ done: 1, total: 1 })
      expect(store.getSetting<number | null>('memory.storyBackfilledAt', null)).not.toBeNull()
    } finally {
      await e.closeMemoryEngine()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('makeJobRunner: memory-forget-agent', () => {
  it('purga cella memorie e note di storia del bot eliminato', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-runjob-forget-'))
    const e = await import('../../main/memory/engine')
    await e.openMemoryEngine({ dataDir: dir })
    try {
      const { writeMemoryNote } = await import('../../main/memory/memory-store')
      const { indexStoryNote, searchHistory } = await import('../../main/memory/history-store')
      await writeMemoryNote('agent_g1', { content: 'privata del bot eliminato', tier: 'core', source: 's', userTurn: true })
      await indexStoryNote('agent_g1', 5, 'user', 'conversazione da dimenticare', 1730000000000)
      const job = enqueueJob(db, { agentId: 'agent_g1', kind: 'memory-forget-agent', payload: {}, runAt: 0, now: 0 })!
      await makeJobRunner(db, fakeTurn([]))(job, emit)
      // correzioni C2: l'oblio è PER CELLA — le due celle non ci sono più
      // (e la ricerca, col nuovo default, non le vede)
      expect((await searchHistory('dimenticare', 'agent_g1'))).toEqual([])
      const engine = await e.memoryEngine()
      expect(await engine.cells()).toEqual(expect.not.arrayContaining(['bot-agent_g1', 'storia-agent_g1']))
      // una SECONDA esecuzione finisce bene: NOT_FOUND = già dimenticata
      await makeJobRunner(db, fakeTurn([]))(job, emit)
    } finally {
      await e.closeMemoryEngine()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

it('a routine recorded as successful is not replayed after restart before the worker returns', async () => {
  const { JobWorker } = await import('../worker')
  const { requeueAllLeased } = await import('../../main/store/jobs')
  const log: Seen[] = []
  const run = makeJobRunner(db, fakeTurn(log))
  const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
    routineId: 3, title: 'Alfa', prompt: 'Prepare a draft'
  }, runAt: 0, now: 0 })!
  const worker = new JobWorker(db, { now: () => 10, runJob: async (...args) => {
    await run(...args)
    // Simulate process loss immediately after the runner returns, before
    // the worker's generic completion path can acknowledge the lease.
    requeueAllLeased(db)
  } }, emit)
  worker.tick()
  await worker.drain()
  const restarted = new JobWorker(db, { now: () => 20, runJob: run }, emit)
  restarted.tick()
  await restarted.drain()
  expect(getJobById(db, job.id)?.status).toBe('done')
  expect(log).toHaveLength(1)
  expect(db.prepare('SELECT outcome FROM routine_runs').all()).toEqual([{ outcome: 'ok' }])
})

it('rolls back the success record when the routine acknowledgement cannot be persisted', async () => {
  const { JobWorker } = await import('../worker')
  const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
    routineId: 3, title: 'Alfa', prompt: 'Prepare a draft'
  }, runAt: 0, now: 0 })!
  db.exec("CREATE TEMP TRIGGER reject_done BEFORE UPDATE OF status ON jobs WHEN NEW.status='done' BEGIN SELECT RAISE(ABORT, 'disk refusal'); END")
  const worker = new JobWorker(db, { now: () => 10, runJob: makeJobRunner(db, fakeTurn([])) }, emit)
  worker.tick()
  await worker.drain()
  expect(getJobById(db, job.id)).toMatchObject({ status: 'queued', attempts: 1 })
  expect(db.prepare('SELECT outcome FROM routine_runs WHERE outcome = ?').all('ok')).toEqual([])
})

it.each(['return', 'throw', 'restart'])('stops a routine with an unconfirmed action on %s', async mode => {
  const { JobWorker } = await import('../worker')
  const { requeueAllLeased } = await import('../../main/store/jobs')
  const { beginEffect } = await import('../../main/store/delivery')
  const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
    routineId: 3, title: 'Alfa', prompt: 'Check the outcome'
  }, runAt: 0, now: 0 })!
  let calls = 0
  const run = makeJobRunner(db, async (_agent, _text, _emit, _images, opts) => {
    calls++
    opts?.onTurnEntry?.(71)
    expect(beginEffect(db, 71, 'synthetic')).toBe(true)
    if (mode === 'restart') requeueAllLeased(db)
    if (mode === 'throw') throw Error('timeout')
  })
  for (const now of [10, 100000]) {
    const worker = new JobWorker(db, { now: () => now, runJob: run }, emit)
    worker.tick()
    await worker.drain()
  }
  expect(calls).toBe(1)
  expect(getJobById(db, job.id)).toMatchObject({ status: 'failed', last_error: 'unverified' })
  expect(db.prepare('SELECT outcome,reason FROM routine_runs').all()).toEqual([{ outcome: 'failed', reason: 'unverified' }])
})

it.each(['FINISHED', 'STOPPED', 'SUPERSEDED', 'AWAITING_USER', 'open', 'result', 'later', 'steered',
  'wrong-agent', 'wrong-title', 'wrong-origin', 'task', 'mission', 'mixed', 'lost-lease', 'throw', 'return'])(
  'reconciles the exact routine after a confirmed effect (%s)', async mode => {
    const { JobWorker } = await import('../worker')
    const { requeueAllLeased } = await import('../../main/store/jobs')
    const { beginEffect, confirmEffect, effectState } = await import('../../main/store/delivery')
    const add = (kind: string, role: string, meta: object, agent = 'a2') =>
      db.prepare('INSERT INTO entries(agent_id,kind,role,meta) VALUES(?,?,?,?)').run(agent, kind, role, JSON.stringify(meta))
    const live = ['lost-lease', 'throw', 'return'].includes(mode)
    const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
      routineId: 3, title: 'Alfa', prompt: 'Check the outcome', ...(!live ? { entryId: 1 } : {})
    }, runAt: 0, now: 0 })!
    const record = () => {
      add('message', 'user', { initiator: mode === 'wrong-origin' ? 'USER' : 'ROUTINE',
        routineTitle: mode === 'wrong-title' ? 'Beta' : 'Alfa' }, mode === 'wrong-agent' ? 'a3' : 'a2')
      beginEffect(db, 1, 'synthetic')
      confirmEffect(db, 1, 'synthetic')
      if (mode === 'mixed') beginEffect(db, 1, 'other')
      if (mode === 'result') add('tool-result', 'system', { callId: 'call' })
      if (mode === 'later') add('message', 'user', {})
      if (mode === 'steered') add('message', 'user', { revisionOf: 1 })
      if (!live && mode !== 'open' && mode !== 'result') {
        add('event', 'system', { turnEnd: mode === mode.toUpperCase() ? mode : 'FINISHED',
          ...(mode === 'task' ? { taskId: 7 } : mode === 'mission' ? { missionRoot: 7 } : {}) })
        if (mode === 'STOPPED') add('event', 'system', { turnEnd: 'FINISHED' })
      }
    }
    if (!live) record()
    let calls = 0
    const run = makeJobRunner(db, async (_agent, _text, _emit, _images, opts) => {
      if (++calls !== 1 || !live) return
      opts?.onTurnEntry?.(1)
      record()
      if (mode === 'lost-lease') requeueAllLeased(db)
      if (mode === 'throw') throw Error('after effect')
    })
    for (const now of [10, 100000]) {
      const worker = new JobWorker(db, { now: () => now, runJob: run }, emit)
      worker.tick()
      await worker.drain()
    }
    const ok = mode === 'FINISHED' || mode === 'steered'
    expect(calls).toBe(live ? 1 : 0)
    expect(effectState(db, 1, 'synthetic')).toBe('confirmed')
    expect(getJobById(db, job.id)?.status).toBe(ok ? 'done' : 'failed')
    expect(db.prepare('SELECT outcome,reason FROM routine_runs').all()).toEqual([
      ok ? { outcome: 'ok', reason: null } : { outcome: 'failed', reason: 'unverified' }
    ])
  })

describe.each(['restart', 'return', 'throw'])('routine terminal without an effect on %s', phase => {
  it.each([
    ['FINISHED', null, 'ok', null],
    ['AWAITING_USER', null, 'input_requested', null],
    ['STOPPED', 'model-error', 'failed', 'other'],
    ['STOPPED', 'rate-limit', 'failed', 'rate-limit'],
    ['STOPPED', 'loop', 'failed', 'other'],
    ['STOPPED', 'interrupt', 'cancelled', 'cancelled'],
    ['SUPERSEDED', null, 'cancelled', 'cancelled']
  ])('reconciles %s (%s) once', async (turnEnd, stopReason, outcome, reason) => {
    const { JobWorker } = await import('../worker')
    const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
      routineId: 3, title: 'Alfa', prompt: 'Check', ...(phase === 'restart' ? { entryId: 1 } : {})
    }, runAt: 0, now: 0 })!
    const record = () => {
      const insert = db.prepare("INSERT INTO entries(agent_id,kind,role,meta) VALUES('a2',?,?,?)")
      insert.run('message', 'user', JSON.stringify({ initiator: 'ROUTINE', routineTitle: 'Alfa' }))
      insert.run('event', 'system', JSON.stringify({ turnEnd: 'FINISHED', taskId: 9 }))
      insert.run('event', 'system', JSON.stringify({ turnEnd, stopReason }))
      insert.run('event', 'system', JSON.stringify({ turnEnd: 'FINISHED' }))
    }
    if (phase === 'restart') record()
    let calls = 0
    const run = makeJobRunner(db, async (_agent, _text, _emit, _images, opts) => {
      calls++
      if (phase === 'restart' || calls > 1) return
      opts?.onTurnEntry?.(1)
      record()
      if (phase === 'throw') throw Error('subscriber disconnected')
    })
    for (const now of [10, 100000]) {
      const worker = new JobWorker(db, { now: () => now, runJob: run }, emit)
      worker.tick()
      await worker.drain()
    }
    expect(calls).toBe(phase === 'restart' ? 0 : 1)
    expect(db.prepare('SELECT outcome,reason FROM routine_runs').all()).toEqual([{ outcome, reason }])
    expect(getJobById(db, job.id)?.status).toBe(outcome === 'failed' ? 'failed' : 'done')
  })
})

it('allows the normal retry when there is no receipt or terminal', async () => {
  const { JobWorker } = await import('../worker')
  const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
    routineId: 3, title: 'Alfa', prompt: 'Check'
  }, runAt: 0, now: 0 })!
  let calls = 0
  const run = makeJobRunner(db, async (_agent, _text, _emit, _images, opts) => {
    if (++calls === 1) {
      opts?.onTurnEntry?.(1)
      db.prepare("INSERT INTO entries(id,agent_id,kind,role,meta) VALUES(1,'a2','message','user',?)").run(JSON.stringify({ initiator: 'ROUTINE', routineTitle: 'Alfa' }))
      throw Error('timeout')
    }
    expect(opts?.resume?.entryId).toBe(1)
    db.prepare("INSERT INTO entries(id,agent_id,kind,role,meta) VALUES(2,'a2','event','system',?)").run(JSON.stringify({ turnEnd: 'FINISHED' }))
  })
  for (const now of [10, 100000]) {
    const worker = new JobWorker(db, { now: () => now, runJob: run }, emit)
    worker.tick()
    await worker.drain()
  }
  expect(calls).toBe(2)
  expect(getJobById(db, job.id)?.status).toBe('done')
  expect(db.prepare('SELECT outcome,reason FROM routine_runs ORDER BY id').all()).toEqual([
    { outcome: 'failed', reason: 'not-responding' }, { outcome: 'ok', reason: null }
  ])
})

it.each(['independent', 'steering', 'task', 'mission', 'other-agent'])(
  'bounds a resumed routine at the next personal request (%s)', async mode => {
    const { JobWorker } = await import('../worker')
    const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
      routineId: 3, title: 'Alfa', prompt: 'Check', entryId: 1
    }, runAt: 0, now: 0 })!
    const insert = db.prepare('INSERT INTO entries(agent_id,kind,role,meta) VALUES(?,?,?,?)')
    insert.run('a2', 'message', 'user', JSON.stringify({ initiator: 'ROUTINE', routineTitle: 'Alfa' }))
    const scope = mode === 'task' ? { taskId: 1 } : mode === 'mission' ? { missionRoot: 1 }
      : mode === 'steering' ? { revisionOf: 1 } : {}
    insert.run(mode === 'other-agent' ? 'a3' : 'a2', 'message', 'user', JSON.stringify(scope))
    insert.run('a2', 'event', 'system', JSON.stringify({ turnEnd: 'FINISHED' }))
    let calls = 0
    const worker = new JobWorker(db, { now: () => 10, runJob: makeJobRunner(db, async () => { calls++ }) }, emit)
    worker.tick()
    await worker.drain()
    expect(calls).toBe(0)
    expect(getJobById(db, job.id)?.status).toBe('done')
    expect(db.prepare('SELECT outcome FROM routine_runs').get()?.outcome).toBe(mode === 'independent' ? 'cancelled' : 'ok')
  })

it.each(['start', 'opening', 'activity', 'ack'] as const)(
  'protects routine recovery from a skipped %s write', async stage => {
    const { JobWorker } = await import('../worker')
    const { beginEffect, confirmEffect } = await import('../../main/store/delivery')
    const job = enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
      routineId: 3, title: 'Alfa', prompt: 'Check the outcome'
    }, runAt: 0, now: 0 })!
    const trigger = {
      start: 'INSERT ON routine_runs',
      opening: "UPDATE OF payload_json ON jobs WHEN json_extract(NEW.payload_json,'$.entryId') IS NOT NULL",
      activity: 'UPDATE OF ended_at ON routine_runs',
      ack: "UPDATE OF status ON jobs WHEN NEW.status='done'"
    }[stage]
    db.exec(`CREATE TEMP TRIGGER skip_write BEFORE ${trigger} BEGIN SELECT RAISE(IGNORE); END`)
    let effects = 0
    const run = makeJobRunner(db, async (agent, _text, _emit, _images, opts) => {
      const row = db.prepare("INSERT INTO entries(agent_id,kind,role,meta) VALUES(?,'message','user',?)")
        .run(agent, JSON.stringify({ initiator: 'ROUTINE', routineTitle: 'Alfa' }))
      const id = Number(row.lastInsertRowid)
      opts?.onTurnEntry?.(id)
      if (!beginEffect(db, id, 'synthetic')) throw Error('duplicate effect')
      effects++
      confirmEffect(db, id, 'synthetic')
      db.prepare("INSERT INTO entries(agent_id,kind,role,meta) VALUES(?,'event','system',?)")
        .run(agent, JSON.stringify({ turnEnd: 'FINISHED' }))
    })
    async function tick(now: number) {
      const worker = new JobWorker(db, { now: () => now, runJob: run }, emit)
      worker.tick()
      await worker.drain()
    }
    await tick(10)
    db.exec('DROP TRIGGER skip_write')
    expect(effects).toBe(stage === 'start' || stage === 'opening' ? 0 : 1)
    expect(getJobById(db, job.id)).toMatchObject({ status: 'queued', attempts: 1 })
    expect(db.prepare("SELECT id FROM routine_runs WHERE outcome='ok'").all()).toEqual([])
    await tick(100000)
    expect(getJobById(db, job.id)?.status).toBe('done')
    expect(effects).toBe(1)
    expect(db.prepare("SELECT id FROM routine_runs WHERE outcome='ok'").all()).toHaveLength(1)
  })

it.each([
  ['waiting user', 0, 'ok'], ['wrong agent', 1, 'ok'], ['unlinked notice', 1, 'ok'],
  ['queued', 0, 'ok'], ['released', 0, 'ok'], ['progress', 1, 'ok'], ['empty', 1, 'ok'],
  ['tool', 1, 'ok'], ['correction', 1, 'ok'], ['notice', 1, 'ok'], ['task', 1, 'ok'],
  ['stopped', 0, 'failed'], ['uncertain', 0, 'failed'], ['confirmed', 0, 'failed'],
  ['later', 0, 'cancelled'], ['input', 0, 'input_requested'], ['missing queue', 1, 'ok']
] as const)('resumes a routine after a final write without acknowledgement (%s)', async (mode, expectedCalls, outcome) => {
  const { JobWorker } = await import('../worker')
  db.exec('ALTER TABLE entries ADD COLUMN content TEXT; CREATE TABLE outbox(entry_id INTEGER PRIMARY KEY, agent_id TEXT)')
  const add = db.prepare("INSERT INTO entries(agent_id,kind,role,meta,content) VALUES('a2',?,?,?,?)")
  add.run('message', 'user', JSON.stringify({ initiator: 'ROUTINE', routineTitle: 'Alfa' }), 'Check')
  const text = mode === 'empty' ? ' ' : '2.2.0'
  add.run('send-message', 'assistant', JSON.stringify({
    final: mode !== 'progress', message: { type: 'text', text },
    ...(mode === 'task' ? { taskId: 1 } : {}), ...(mode === 'released' ? {} : { held: true })
  }), text)
  if (mode !== 'released' && mode !== 'missing queue') db.exec("INSERT INTO outbox VALUES(2, 'a2')")
  if (mode === 'released') add.run('notice', 'system', JSON.stringify({ ui: { id: 'notice.awayLine' } }), 'Away')
  if (mode === 'notice') add.run('notice', 'system', null, 'Other')
  if (mode === 'tool') add.run('tool-call', 'assistant', null, 'call')
  if (mode === 'correction') add.run('message', 'user', '{"revisionOf":1}', 'change')
  if (mode === 'stopped') add.run('event', 'system', '{"turnEnd":"STOPPED"}', '')
  if (mode === 'input') add.run('event', 'system', '{"turnEnd":"AWAITING_USER"}', '')
  if (mode === 'later') add.run('message', 'user', null, 'new')
  if (mode === 'uncertain' || mode === 'confirmed') db.prepare("INSERT INTO effect_receipts VALUES(1,'write',?)").run(mode)
  enqueueJob(db, { agentId: 'a2', kind: 'routine-run', payload: {
    routineId: 3, title: 'Alfa', prompt: 'Check', entryId: 1
  }, runAt: 0, now: 0 })
  if (mode === 'waiting user' || mode === 'wrong agent' || mode === 'unlinked notice') {
    const queued = enqueueJob(db, { agentId: mode === 'wrong agent' ? 'a1' : 'a2', kind: 'user-message',
      payload: { text: 'New task' }, runAt: 100, now: 1 })!
    add.run('notice', 'system', JSON.stringify({
      ui: { id: 'notice.agentBusyQueued' }, queueJobId: mode === 'unlinked notice' ? undefined : queued.id
    }), 'Queued')
  }
  const log: Seen[] = []
  const worker = new JobWorker(db, { now: () => 10, runJob: makeJobRunner(db, fakeTurn(log)) }, emit)
  worker.tick()
  await worker.drain()
  expect(log).toHaveLength(expectedCalls)
  expect(db.prepare('SELECT outcome FROM routine_runs').all()).toEqual([{ outcome }])
})
