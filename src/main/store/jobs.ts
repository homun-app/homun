import { DeliveryWriteError } from './delivery'
import { openJobPayload } from './chat-protection'
import { assertAttempt } from './attempt'
// Coda durevole (tabella jobs): il runtime degli agenti vive nel daemon e il
// lavoro sopravvive a crash e riavvii (§6.2). Funzioni SQL pure: ricevono la
// connessione e l'istante corrente, niente timer né effetti nascosti, così i
// test girano su un :memory: senza Electron.
import type { DatabaseSync } from 'node:sqlite'
import { currentMission, MISSION_DDL } from './mission-context'
import { currentWork, teamWorkOf } from './work-context'

export type JobKind = 'mission-quality' | 'mission-plan' | 'user-message' | 'routine-run' | 'task-run' | 'group-turn' | 'subagent-run' | 'memory-embed' | 'memory-index-story' | 'memory-story-backfill' | 'memory-forget-agent'
export type JobStatus = 'queued' | 'leased' | 'done' | 'failed'

export interface Job {
  id: number
  agent_id: string
  kind: JobKind
  payload: Record<string, unknown>
  run_at: number
  status: JobStatus
  lease_until: number | null
  attempts: number
  last_error: string | null
  created_at: number
}

interface JobRow {
  id: number; agent_id: string; kind: string; payload_json: string; run_at: number
  status: string; lease_until: number | null; attempts: number; last_error: string | null; created_at: number
}

function rowToJob(db: DatabaseSync, r: JobRow): Job {
  return {
    id: r.id, agent_id: r.agent_id, kind: r.kind as JobKind, payload: openJobPayload(db, r.agent_id, r.id, r.payload_json),
    run_at: r.run_at, status: r.status as JobStatus, lease_until: r.lease_until,
    attempts: r.attempts, last_error: r.last_error, created_at: r.created_at
  }
}

/** Schema della coda (usato da db.ts e dai test su :memory:). */
export const JOBS_DDL = `
    ${MISSION_DDL}
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      run_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      lease_until INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_due ON jobs(status, run_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_agent ON jobs(agent_id, status);
  `

export interface EnqueueInput {
  agentId: string
  kind: JobKind
  payload: Record<string, unknown>
  runAt: number
  now: number
}

/**
 * X1 (fase sicurezza-beta16): la guardia della coda — true se l'agente del job
 * è un bot RIMOSSO (archived_at/deleted_at suoi o del PADRE: i sottoagenti
 * seguono il padre). Funzione SQL pura sulla connessione passata; senza la
 * tabella agents (coda pura dei test con il solo JOBS_DDL) non decide: false.
 */
export function agentRemovedForJobs(db: DatabaseSync, agentId: string): boolean {
  try {
    const row = db.prepare(`
      SELECT a.archived_at AS self_archived, a.deleted_at AS self_deleted,
             p.archived_at AS parent_archived, p.deleted_at AS parent_deleted
      FROM agents a LEFT JOIN agents p ON p.id = a.parent_id
      WHERE a.id = ?
    `).get(agentId) as
      | { self_archived: number | null; self_deleted: number | null; parent_archived: number | null; parent_deleted: number | null }
      | undefined
    if (!row) return false
    return Boolean(row.self_archived || row.self_deleted || row.parent_archived || row.parent_deleted)
  } catch {
    // niente tabella agents: la coda non sa dire — il job nasce (come prima)
    return false
  }
}

/**
 * X1: enqueueJob RIFIUTA i job per un bot rimosso — torna null e lascia una
 * riga di log. Unico esposto: 'memory-forget-agent', l'oblio del bot
 * eliminato DEVE girare dopo la cancellazione (la riga può essere già via).
 */
export function enqueueJob(db: DatabaseSync, input: EnqueueInput): Job | null {
  if (input.kind !== 'memory-forget-agent' && agentRemovedForJobs(db, input.agentId)) {
    console.log(`[sandbotd] job ${input.kind} per ${input.agentId} rifiutato: bot rimosso (archiviato o eliminato)`)
    return null
  }
  // Only work delegated by this turn inherits the scope. New human messages
  // and timer events always start independently.
  const descendant = input.kind === 'subagent-run' || input.kind === 'task-run' ||
    (input.kind === 'user-message' && ['AGENT', 'SUBAGENTS_DONE', 'TASK_DONE'].includes(String(input.payload.initiator)))
  const root = descendant ? currentMission() : undefined
  const caused = descendant || (input.kind === 'user-message' && ['SHELL_DONE', 'DELEGATION_UNDELIVERED'].includes(String(input.payload.initiator)))
  const work = input.payload.workKey ?? (input.kind === 'group-turn' ? teamWorkOf(db, input.payload) : caused ? currentWork() : undefined)
  const payload = { ...input.payload, ...(root ? { missionId: root } : {}), ...(work ? { workKey: work } : {}) }
  const inserted = db.prepare('INSERT INTO jobs(agent_id, kind, payload_json, run_at, status, attempts, created_at) VALUES(?,?,?,?,?,0,?)')
    .run(input.agentId, input.kind, JSON.stringify(payload), input.runAt, 'queued', input.now)
  if (inserted.changes !== 1) throw new DeliveryWriteError('Job was not queued')
  const job = getJobById(db, Number(inserted.lastInsertRowid))
  if (!job) throw Error('Queued job missing')
  return job
}

export function getJobById(db: DatabaseSync, id: number): Job | null {
  const r = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined
  return r ? rowToJob(db, r) : null
}

/** Tutti i job (debug/test). */
export function listJobs(db: DatabaseSync): Job[] {
  return (db.prepare('SELECT * FROM jobs ORDER BY id').all() as unknown as JobRow[]).map(r => rowToJob(db, r))
}

/**
 * Registra nel payload l'id dell'entry che apre il turno del job: al
 * tentativo successivo (crash/exception) il turno RIPRENDE da lì invece di
 * riscrivere il messaggio utente (R1).
 */
export function setJobEntryId(db: DatabaseSync, jobId: number, entryId: number): void {
  assertAttempt()
  const job = getJobById(db, jobId)
  if (!job) return
  const result = db.prepare('UPDATE jobs SET payload_json = ? WHERE id = ?').run(JSON.stringify({ ...job.payload, entryId }), jobId)
  if (job.kind === 'routine-run' && result.changes !== 1) throw Error('Routine opening was not linked')
}

/**
 * A request that waited for a model may start after other turns have ended.
 * Remember where the transcript stood, once, so a retry can tell its own end
 * from theirs.
 */
export function markJobHeldUntil(db: DatabaseSync, job: Job): number | undefined {
  if (typeof job.payload.heldUntil === 'number') return job.payload.heldUntil
  // Interrupted before it waited: what follows its opening may be its own work.
  if (job.payload.unstarted !== true) return undefined
  assertAttempt()
  const last = db.prepare('SELECT MAX(id) AS id FROM entries WHERE agent_id=?').get(job.agent_id) as { id: number | null }
  const heldUntil = Math.max(Number(job.payload.entryId), last.id ?? 0)
  db.prepare("UPDATE jobs SET payload_json=json_set(payload_json,'$.heldUntil',?) WHERE id=?").run(heldUntil, job.id)
  return heldUntil
}

/** Job in lease (attivo) per un agente: al più UN job attivo per agente. */
export function activeJobForAgent(db: DatabaseSync, agentId: string): Job | null {
  const r = db.prepare("SELECT * FROM jobs WHERE agent_id = ? AND status = 'leased'").get(agentId) as JobRow | undefined
  return r ? rowToJob(db, r) : null
}

/** Tetto della coda dei messaggi utente per agente (fase 1/2; correzione A1: vale anche per send_to_agent). */
export const MAX_USER_MESSAGE_QUEUE = 10

/**
 * D2 (fase deleghe): il ritmo dei tentativi di una delega ferma dalla coda
 * piena del destinatario — un tentativo ogni 2 minuti, al massimo 30 minuti
 * (poi il messaggio torna al mittente come «non consegnato»).
 */
export const DELEGATION_RETRY_STEP_MS = 2 * 60_000
export const DELEGATION_RETRY_MAX_MS = 30 * 60_000

/**
 * Messaggi utente in attesa per un agente (il tetto coda della fase 1).
 * D2 (fase deleghe): i job delegationRetry (la delega che aspetta che la
 * coda si liberi) NON contano — stanno FUORI dalla cosa che li blocca, se
 * no la terrebbero piena per sempre.
 */
export function pendingUserMessages(db: DatabaseSync, agentId: string): number {
  const r = db.prepare(`
    SELECT COUNT(*) AS n FROM jobs
    WHERE agent_id = ? AND status = 'queued' AND kind = 'user-message'
      AND COALESCE(json_extract(payload_json, '$.delegationRetry'), 0) = 0
  `).get(agentId) as { n: number }
  return r.n
}

/**
 * Correzione A1: i messaggi tra la coppia di agenti già ACCODATI (job
 * user-message con initiator AGENT, in coda o in lease, entro l'ultima ora) —
 * la parte del limite orario che il transcript non vede finché il turno del
 * destinatario non parte. I job con entryId sono già diventati entry del
 * destinatario (ripresa dopo crash): contarli conteggierebbe due volte.
 * D1 (fase deleghe): i job userRequested (deleghe nate in un turno
 * dell'utente) NON contano — non sono catene.
 */
export function pendingAgentPairJobs(db: DatabaseSync, a: string, b: string, now: number): number {
  const r = db.prepare(`
    SELECT COUNT(*) AS n FROM jobs
    WHERE kind = 'user-message' AND status IN ('queued','leased')
      AND created_at > ?
      AND json_extract(payload_json, '$.initiator') = 'AGENT'
      AND json_extract(payload_json, '$.entryId') IS NULL
      AND COALESCE(json_extract(payload_json, '$.userRequested'), 0) = 0
      AND (
        (json_extract(payload_json, '$.fromAgentId') = ? AND json_extract(payload_json, '$.toAgentId') = ?)
        OR (json_extract(payload_json, '$.fromAgentId') = ? AND json_extract(payload_json, '$.toAgentId') = ?)
      )
  `).get(now - 3_600_000, a, b, b, a) as { n: number }
  return r.n
}

/**
 * D2 (fase deleghe): quando la finestra oraria della coppia si libera anche
 * contando i GIÀ ACCODATI — il created_at del più vecchio job di catena
 * della coppia + 1 ora; null se non ce ne sono. È il runAt del messaggio
 * che il limite orario ha fermato (stessa finestra di pendingAgentPairJobs).
 */
export function pendingAgentPairReleaseAt(db: DatabaseSync, a: string, b: string, now: number): number | null {
  const r = db.prepare(`
    SELECT MIN(created_at) AS oldest FROM jobs
    WHERE kind = 'user-message' AND status IN ('queued','leased')
      AND created_at > ?
      AND json_extract(payload_json, '$.initiator') = 'AGENT'
      AND json_extract(payload_json, '$.entryId') IS NULL
      AND COALESCE(json_extract(payload_json, '$.userRequested'), 0) = 0
      AND (
        (json_extract(payload_json, '$.fromAgentId') = ? AND json_extract(payload_json, '$.toAgentId') = ?)
        OR (json_extract(payload_json, '$.fromAgentId') = ? AND json_extract(payload_json, '$.toAgentId') = ?)
      )
  `).get(now - 3_600_000, a, b, b, a) as { oldest: number | null }
  return r.oldest === null ? null : Number(r.oldest) + 3_600_000
}

/**
 * D2 (fase deleghe): il job di retry della delega torna in coda con un nuovo
 * runAt SENZA passare da done/failed — il tentativo non è fallito, aspetta.
 */
export function postponeJob(db: DatabaseSync, jobId: number, runAt: number): void {
  assertAttempt()
  db.prepare("UPDATE jobs SET status = 'queued', lease_until = NULL, run_at = ? WHERE id = ?").run(runAt, jobId)
}

/**
 * Riporta in coda i job con lease scaduto (crash del worker): al riavvio i
 * `leased` orfani tornano `queued` e verranno ripresi col prossimo tick.
 */
export function recoverExpiredLeases(db: DatabaseSync, now: number): number {
  const r = db.prepare("UPDATE jobs SET status = 'queued' WHERE status = 'leased' AND lease_until IS NOT NULL AND lease_until <= ?")
    .run(now)
  return Number(r.changes)
}

/**
 * All'avvio del daemon: il lock garantisce un solo daemon per directory dati,
 * quindi OGNI job 'leased' appartiene a un processo morto — torna subito in
 * 'queued' invece di aspettare la scadenza del lease (2 minuti).
 * A turn that keeps taking the engine down would otherwise restart every
 * second and pay for a model call each time. Two restarts resume at once, then
 * the wait doubles up to an hour. The work itself is never dropped.
 */
export function requeueAllLeased(db: DatabaseSync, now = Date.now()): number {
  const orphans = db.prepare("SELECT id, attempts FROM jobs WHERE status = 'leased'").all() as Array<{ id: number; attempts: number }>
  const requeue = db.prepare("UPDATE jobs SET status = 'queued', lease_until = NULL, run_at = max(run_at, ?) WHERE id = ?")
  for (const { id, attempts } of orphans) {
    requeue.run(attempts > 2 ? now + Math.min(retryDelayMs(attempts - 2), MAX_CRASH_DELAY_MS) : 0, id)
  }
  return orphans.length
}

const MAX_CRASH_DELAY_MS = 3_600_000

/**
 * Prende in lease i job dovuti: candidate `queued` con run_at<=now per agenti
 * senza job attivi, poi claim atomico per riga con UPDATE … RETURNING. La
 * clausola "agente senza lease attivo" è ripetuta DENTRO l'UPDATE: due job
 * dello stesso agente tra i candidati non vengono mai presi insieme (il
 * secondo vede il primo già leased dalla statement precedente).
 *
 * Fase 12 (punto 4): `maxSubagentLeases` è il TETO GLOBALE dei sottoagenti in
 * esecuzione — un job subagent-run è reclamabile solo se i subagent-run in
 * lease sono meno del tetto (default 3, setting subagents.maxConcurrent:
 * Ollama cloud esegue 1 modello alla volta col piano Free, 3 col Pro). Anche
 * questa condizione è ripetuta DENTRO l'UPDATE, come quella dell'agente: un
 * figlio che finisce libera il posto per il prossimo. I job NORMALI non sono
 * toccati dal tetto.
 */
export function claimDueJobs(db: DatabaseSync, now: number, leaseMs: number, limit = 5, maxSubagentLeases = Number.POSITIVE_INFINITY, busy: string[] = []): Job[] {
  const cap = Math.max(0, Math.floor(maxSubagentLeases))
  const candidates = db.prepare(`
    SELECT id FROM jobs
    WHERE status = 'queued' AND run_at <= ?
      AND agent_id NOT IN (SELECT value FROM json_each(?))
      AND NOT EXISTS (SELECT 1 FROM team_missions m WHERE m.root=json_extract(jobs.payload_json,'$.missionId') AND m.state='paused')
      AND NOT EXISTS (SELECT 1 FROM mission_escalations e WHERE e.root=json_extract(jobs.payload_json,'$.missionId') AND e.member=jobs.agent_id AND e.status='asked')
      AND agent_id NOT IN (SELECT agent_id FROM jobs WHERE status = 'leased')
      AND (kind != 'subagent-run' OR (SELECT COUNT(*) FROM jobs WHERE kind = 'subagent-run' AND status = 'leased') < ?)
    ORDER BY run_at, id
    LIMIT ?
  `).all(now, JSON.stringify(busy), cap, limit) as Array<{ id: number }>
  const claimed: Job[] = []
  for (const c of candidates) {
    const rows = db.prepare(`
      UPDATE jobs SET status = 'leased', lease_until = ?, attempts = attempts + 1
      WHERE id = ? AND status = 'queued'
        AND NOT EXISTS (SELECT 1 FROM team_missions m WHERE m.root=json_extract(jobs.payload_json,'$.missionId') AND m.state='paused')
        AND NOT EXISTS (SELECT 1 FROM mission_escalations e WHERE e.root=json_extract(jobs.payload_json,'$.missionId') AND e.member=jobs.agent_id AND e.status='asked')
        AND agent_id NOT IN (SELECT agent_id FROM jobs WHERE status = 'leased')
        AND (kind != 'subagent-run' OR (SELECT COUNT(*) FROM jobs WHERE kind = 'subagent-run' AND status = 'leased') < ?)
      RETURNING *
    `).all(now + leaseMs, c.id, cap) as unknown as JobRow[]
    if (rows[0]) claimed.push(rowToJob(db, rows[0]))
  }
  return claimed
}

/** Rinnova il lease di un job in corso (heartbeat): true se il job era ancora in lease. */
const owned = "id = ? AND attempts = ? AND status = 'leased' AND lease_until > ?"

export function ownsJob(db: DatabaseSync, job: Job, now: number): boolean {
  return !!db.prepare(`SELECT 1 FROM jobs WHERE ${owned}`).get(job.id, job.attempts, now)
}

export function renewLease(db: DatabaseSync, job: Job, now: number, leaseMs: number): boolean {
  return !!db.prepare(`UPDATE jobs SET lease_until = ? WHERE ${owned}`)
    .run(now + leaseMs, job.id, job.attempts, now).changes
}

const freshMessage = "agent_id=? AND kind='user-message' AND status='queued' AND attempts=0"
// what a bot tells its helper at work is delivered the same way
const freshDelivery = "agent_id=? AND kind IN ('user-message','subagent-run') AND status='queued' AND attempts=0"

export function consumeQueuedMessage(db: DatabaseSync, id: number, agent: string): boolean {
  const match = 'id=? AND ' + freshDelivery
  if (db.prepare(`UPDATE jobs SET status='done', payload_json='{}' WHERE ${match}`).run(id, agent).changes) return true
  // A stale delivery can be ignored. A failed write must stop the old turn.
  if (db.prepare(`SELECT 1 FROM jobs WHERE ${match}`).get(id, agent)) throw Error('Correction was not claimed')
  return false
}

export function hasQueuedCorrection(db: DatabaseSync, agent: string, opening: number): boolean {
  return !!db.prepare(`SELECT 1 FROM jobs WHERE ${freshMessage}
    AND json_extract(payload_json,'$.extraMeta.revisionOf')=?
    AND json_extract(payload_json,'$.initiator') IS NULL
    AND json_extract(payload_json,'$.respondedTo') IS NULL
    AND json_extract(payload_json,'$.entryId') IS NULL
    AND json_extract(payload_json,'$.fromAgentId') IS NULL
    AND json_extract(payload_json,'$.missionId') IS NULL LIMIT 1`).get(agent, opening)
}

/**
 * Correzioni 2 (R3): quando un job `user-message` finisce (done o failed
 * definitivo) il payload si SVUOTA — il testo del messaggio non resta per
 * sempre nella tabella: vive già nelle entry, dove l'utente lo vede e lo può
 * cancellare. Nessuno legge il payload di un job finito (il runner legge i
 * job che esegue, la ripresa dopo crash usa payload.entryId finché il job
 * può ancora girare, la UI non guarda la tabella jobs). Gli altri kind
 * (routine-run, task-run, …) tengono il payload com'è.
 */
export function completeJob(db: DatabaseSync, job: Job, now: number): boolean {
  return db.prepare(`
    UPDATE jobs
    SET status = 'done', lease_until = NULL,
        payload_json = CASE WHEN kind = 'user-message' THEN '{}' ELSE payload_json END
    WHERE ${owned}
  `).run(job.id, job.attempts, now).changes === 1
}

/** Backoff esponenziale tra i tentativi: 30s · 60s · 120s · 240s dopo i primi 4 fallimenti. */
export function retryDelayMs(attempts: number): number {
  return 30_000 * 2 ** Math.max(0, attempts - 1)
}

export const MAX_ATTEMPTS = 5

// A terminal failure clears the job payload. Only the transcript can tell
// whether this send had already started, including hidden card answers.
export function failedBeforeOpening(db: DatabaseSync, agentId: string): Set<number> {
  const failed = db.prepare("SELECT id FROM jobs WHERE agent_id=? AND kind='user-message' AND status='failed'").all(agentId)
  const ids = new Set(failed.map(row => Number(row.id)))
  if (ids.size) {
    const openings = db.prepare(`SELECT json_extract(meta, '$.queueJobId') AS job
      FROM entries WHERE agent_id=? AND kind='message' AND role='user' AND meta IS NOT NULL`)
    for (const row of openings.iterate(agentId)) {
      if (typeof row.job === 'number') ids.delete(row.job)
    }
  }
  return ids
}

export type FailOutcome = 'retry' | 'failed'

export type RoutineTerminalFailure = 'unverified' | 'rate-limit' | 'other'

export function failTerminalRoutine(db: DatabaseSync, job: Job, now: number, reason: RoutineTerminalFailure): void {
  const result = db.prepare(`UPDATE jobs SET status='failed', lease_until=NULL, last_error=?
    WHERE kind='routine-run' AND ${owned}`).run(reason, job.id, job.attempts, now)
  if (!result.changes) throw Error('Job lease lost')
}

/**
 * Registra l'esito negativo di un tentativo: sotto il massimo riprova in
 * coda con backoff esponenziale, altrimenti il job è `failed` per sempre.
 */
export function failJob(db: DatabaseSync, job: Job, now: number, error: string): FailOutcome | undefined {
  if (job.attempts >= MAX_ATTEMPTS) {
    // correzioni 2 (R3): il fallimento DEFINITIVO svuota il payload dei
    // user-message (il retry qui sotto NON li tocca: payload.entryId serve
    // alla ripresa del turno)
    const result = db.prepare(`
      UPDATE jobs
      SET status = 'failed', lease_until = NULL, last_error = ?,
          payload_json = CASE WHEN kind = 'user-message' THEN '{}' ELSE payload_json END
      WHERE ${owned}
    `).run(error, job.id, job.attempts, now)
    return result.changes ? 'failed' : undefined
  }
  const result = db.prepare(`UPDATE jobs SET status = 'queued', lease_until = NULL, run_at = ?, last_error = ? WHERE ${owned}`)
    .run(now + retryDelayMs(job.attempts), error, job.id, job.attempts, now)
  return result.changes ? 'retry' : undefined
}

/**
 * OA5 (fase onboarding-a): quanto a lungo il job che aspetta un modello sta
 * in coda senza che nessun worker lo prenda (un anno: si sveglia SOLO con
 * releaseJobsHeldForModel, mai per scadenza).
 */
export const HELD_FOR_MODEL_MS = 365 * 24 * 3600 * 1000

/**
 * OA5: il job torna in coda TRATTENUTO (run_at lontanissimo, lease via,
 * payload.waitingModel): il messaggio utente è già nel transcript, il turno
 * riprenderà da lì (payload.entryId, resume quiet) appena il modello c'è.
 */
export function holdJobForModel(db: DatabaseSync, job: Job, now: number): void {
  // The attempt that waits has done nothing. `job` is as it was claimed: an
  // opening or a mark already there comes from an earlier attempt, which may
  // have worked and read outside content that must stay part of this request.
  const unstarted = job.payload.entryId === undefined || (job.payload.unstarted === true && job.payload.heldUntil === undefined)
  db.prepare(`UPDATE jobs SET status='queued', lease_until=NULL, run_at=?,
    payload_json=json_set(json_remove(payload_json,?),'$.waitingModel',json('true'),'$.heldForModel',json('true'),'$.unstarted',json(?))
    WHERE ${owned}`).run(now + HELD_FOR_MODEL_MS, unstarted ? '$.heldUntil' : '$.none', String(unstarted), job.id, job.attempts, now)
}

/** The user paused the mission: the job waits in the queue, and claimDueJobs leaves it there until the resume. */
export function requeueJob(db: DatabaseSync, job: Job, now: number): void {
  db.prepare(`UPDATE jobs SET status='queued', lease_until=NULL, run_at=? WHERE ${owned}`).run(now, job.id, job.attempts, now)
}

/**
 * OA5: un modello valido è stato salvato — i job trattenuti tornano dovuti
 * ADESSO (il worker li prende al prossimo tick). heldForModel resta nel
 * payload: la ripresa del turno è QUIET. Torna quanti ne ha rilanciati:
 * gli altri job in coda non si toccano.
 */
export function releaseJobsHeldForModel(db: DatabaseSync, now: number, hasModel: (agentId: string) => boolean = () => true): number {
  const held = listJobs(db).filter((j) => j.status === 'queued' && j.kind === 'user-message' && j.payload.waitingModel === true && hasModel(j.agent_id))
  for (const j of held) {
    const payload = { ...j.payload }
    delete payload.waitingModel
    db.prepare('UPDATE jobs SET run_at = ?, payload_json = ? WHERE id = ?').run(now, JSON.stringify(payload), j.id)
  }
  return held.length
}

/** Azzera i job di un agente eliminato (né eseguibili né recuperabili). */
export function cancelAgentJobs(db: DatabaseSync, agentId: string): void {
  db.prepare("DELETE FROM jobs WHERE agent_id = ? AND status IN ('queued','leased')").run(agentId)
}

/**
 * X1 (fase sicurezza-beta16): annulla UN job (il worker lo usa per i job di un
 * bot rimosso rimasti in coda — accodati prima dell'archiviazione o arrivati
 * da una versione precedente): la riga sparisce, come cancelAgentJobs.
 */
export function cancelJob(db: DatabaseSync, jobId: number): void {
  db.prepare("DELETE FROM jobs WHERE id = ? AND status IN ('queued','leased')").run(jobId)
}

/**
 * Correzioni C1: i job memory-index-story GIÀ fatti o falliti dalle versioni
 * precedenti portano il testo del messaggio nel payload — l'utente non lo
 * vede e non può cancellarlo. La migrazione lo svuota (una volta: i job nuovi
 * portano solo l'id dell'entry). Ritorna quante righe ha ripulito.
 */
export function clearStoryJobPayloads(db: DatabaseSync): number {
  const r = db.prepare(
    "UPDATE jobs SET payload_json = '{}' WHERE kind = 'memory-index-story' AND status IN ('done','failed') AND payload_json != '{}'"
  ).run()
  return Number(r.changes)
}

/**
 * Correzioni C1: come clearStoryJobPayloads, ma per i job user-message
 * fatti o falliti dalle versioni precedenti il passaggio a done/failed che
 * svuota il payload: il testo del messaggio dell'utente esce dalla tabella
 * UNA volta al boot (ritorna quante righe ha ripulito).
 */
export function clearUserMessageJobPayloads(db: DatabaseSync): number {
  const r = db.prepare(
    "UPDATE jobs SET payload_json = '{}' WHERE kind = 'user-message' AND status IN ('done','failed') AND payload_json != '{}'"
  ).run()
  return Number(r.changes)
}

// ---- D4 (fase deleghe): la coda non cresce a vuoto ----

/** D4: i job FINITI (done/failed) si cancellano dopo 7 giorni. */
export const JOB_CLEANUP_AFTER_MS = 7 * 24 * 3_600_000

/** D4: la pulizia va a BLOCCHI di 5.000 righe (mai una DELETE gigante). */
export const JOB_CLEANUP_BATCH = 5_000

/**
 * D4: pulizia dei job finiti (done/failed — gli annullati sono già righe
 * via) più vecchi di 7 giorni (created_at), in transazione e a blocchi di
 * JOB_CLEANUP_BATCH: il DB non resta mai con una DELETE da milioni di righe
 * in un colpo solo. I job user-message finiti mantengono la regola di oggi
 * sul payload ripulito (completeJob/failJob svuotano alla chiusura). Ritorna
 * quante righe ha tolto.
 */
export function cleanupFinishedJobs(
  db: DatabaseSync,
  now: number,
  opts: { olderThanMs?: number; batchSize?: number } = {}
): number {
  const cutoff = now - (opts.olderThanMs ?? JOB_CLEANUP_AFTER_MS)
  const batch = Math.max(1, opts.batchSize ?? JOB_CLEANUP_BATCH)
  const del = db.prepare(
    "DELETE FROM jobs WHERE id IN (SELECT id FROM jobs WHERE status IN ('done','failed') AND created_at <= ? ORDER BY id LIMIT ?)"
  )
  let total = 0
  for (;;) {
    db.exec('BEGIN')
    try {
      const n = Number(del.run(cutoff, batch).changes)
      db.exec('COMMIT')
      total += n
      if (n < batch) break
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return total
}

/**
 * Fase 8 (§3bis L7): annulla i job di un task interrotto dall'utente (il
 * task-run in coda non deve partire; quello in volo lo ferma interruptTask).
 */
export function cancelTaskJobs(dbs: DatabaseSync, taskId: number): number {
  const r = dbs.prepare(`
    DELETE FROM jobs
    WHERE kind = 'task-run' AND status IN ('queued','leased')
      AND json_extract(payload_json, '$.taskId') = ?
  `).run(taskId)
  return Number(r.changes)
}
