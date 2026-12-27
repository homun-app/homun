import { withAttempt } from '../main/store/attempt'
// Worker della coda durevole: recupera i lease scaduti, prende in lease i job
// dovuti (al più UN job attivo per agente), li esegue e rinnova il lease a
// ogni passo del loop dell'agente (heartbeat sugli eventi, con fallback a
// timer). I fallimenti ripartono in coda con backoff esponenziale, massimo 5
// tentativi. Tutto il ritmo passa da deps.now(): nei test il tempo è finto.
import type { DatabaseSync } from 'node:sqlite'
import { deliveryTransaction } from '../main/store/delivery'
import { inMission } from '../main/store/mission-context'
import { inWork, workOf } from '../main/store/work-context'
import {
  failedBeforeOpening, recoverExpiredLeases, claimDueJobs, renewLease, ownsJob, completeJob, failJob, failTerminalRoutine, type RoutineTerminalFailure, agentRemovedForJobs, cancelJob, type Job,
  requeueJob
} from '../main/store/jobs'
import { getSetting } from '../main/store/db'
import { holdJobForModel } from '../main/store/jobs'
import { MissionPaused, TurnHeldForModel } from '../main/agent/turn-held'
import { DEFAULT_SUBAGENT_CONCURRENCY } from '../main/store/subagents'
import type { SandbotEvent } from '../shared/types'

const DEFAULT_LEASE_MS = 2 * 60_000
const DEFAULT_TICK_MS = 1000
const STALE_AFTER_MS = 90_000
/** Rinnovo del lease: a ogni evento dell'agente, comunque non più spesso di così. */
const HEARTBEAT_MIN_INTERVAL_MS = 10_000
/** Fallback se il turno non emette nulla (modello silenzioso, attesa lunga). */
const HEARTBEAT_FALLBACK_MS = 30_000

type Emitter = (e: SandbotEvent) => void

export interface WorkerDeps {
  /** A dedicated runtime can freeze claims and leave leases for trusted cleanup. */
  workAllowed?(): boolean
  now(): number
  /** A routine occurrence has failed for good. Must not throw. */
  onRoutineFailed?(job: Job): void
  /** Esegue un job (user-message/routine-run); emit è già cablato al heartbeat. */
  runJob(job: Job, emit: Emitter, finishRoutine?: (record: () => void, reason?: RoutineTerminalFailure) => void): Promise<void>
  onError?(job: Job, err: unknown, outcome: 'retry' | 'failed'): void
  /**
   * Fase 12 (punto 4): il tetto dei subagent-run in lease contemporaneamente
   * (default: setting subagents.maxConcurrent, 3). Iniettabile nei test.
   */
  maxSubagentLeases?(): number
}

export class JobWorker {
  private timer: NodeJS.Timeout | null = null
  private readonly busy = new Set<string>()
  private ticking = false
  private stopped = false
  private cycle: 'starting' | 'paused' | 'ready' | 'failed' = 'starting'
  private lastCycle: number | null = null

  // Passive signal for ping. Neither the age of a queued job nor a busy
  // specialist indicates that the claim loop itself stopped.
  queueHealth() {
    const age = this.lastCycle === null ? null : this.deps.now() - this.lastCycle
    const stale = age === null || !Number.isFinite(age) || age < 0 || age > STALE_AFTER_MS
    return {
      state: this.stopped ? 'stopped' : this.cycle === 'ready' && stale ? 'stale' : this.cycle,
      lastCycleAgoMs: age !== null && Number.isFinite(age) && age >= 0 ? age : null
    }
  }

  private readonly inflight = new Map<number, Promise<void>>()

  constructor(
    private readonly db: DatabaseSync,
    private readonly deps: WorkerDeps,
    private readonly emit: Emitter,
    private readonly leaseMs = DEFAULT_LEASE_MS,
    /** in test: 0 disattiva il throttle del heartbeat */
    private readonly heartbeatMinMs = HEARTBEAT_MIN_INTERVAL_MS
  ) {}

  start(intervalMs = DEFAULT_TICK_MS): void {
    if (this.timer) return
    this.stopped = false
    this.timer = setInterval(() => this.tick(), intervalMs)
    this.timer.unref()
    this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.stopped = true
  }

  /** Tick immediato (dopo un enqueue, per far partire il job subito). */
  poke(): void {
    this.tick()
  }

  /** Un tick: recovery dei lease scaduti + claim ed esecuzione dei job dovuti. */
  tick(): void {
    if (this.ticking) return
    if (this.deps.workAllowed?.() === false) {
      this.cycle = 'paused'
      return
    }
    this.ticking = true
    try {
      const now = this.deps.now()
      recoverExpiredLeases(this.db, now)
      const cap = this.deps.maxSubagentLeases?.() ?? getSetting<number>('subagents.maxConcurrent', DEFAULT_SUBAGENT_CONCURRENCY)
      for (const job of claimDueJobs(this.db, now, this.leaseMs, 5, cap, [...this.busy])) {
        // fire-and-forget: più agenti in parallelo, uno per agente
        this.busy.add(job.agent_id)
        const p = this.runOne(job).finally(() => {
          this.busy.delete(job.agent_id)
          this.inflight.delete(job.id)
        })
        this.inflight.set(job.id, p)
      }
      this.lastCycle = now
      this.cycle = 'ready'
    } catch (error) {
      this.cycle = 'failed'
      throw error
    } finally {
      this.ticking = false
    }
  }

  /** Attende che i job in volo finiscano (test/chiusura pulita). */
  async drain(): Promise<void> {
    while (this.inflight.size) await Promise.allSettled([...this.inflight.values()])
  }

  private async runOne(job: Job): Promise<void> {
    // X1 (fase sicurezza-beta16): i job di un bot RIMOSSO (archiviato o
    // eliminato, padri dei figli compreso) si ANNULLANO, non girano — restano
    // solo i memory-forget-agent, che devono dimenticare proprio quel bot.
    if (job.kind !== 'memory-forget-agent' && agentRemovedForJobs(this.db, job.agent_id)) {
      console.log(`[sandbotd] job ${job.id} (${job.kind}) di ${job.agent_id} annullato: bot rimosso (archiviato o eliminato)`)
      cancelJob(this.db, job.id)
      return
    }
    // A follow-up may outlive its originating team. Never run orphaned work
    // or transfer a mission to a replacement coordinator implicitly.
    if (typeof job.payload.missionId === 'number' && !this.db.prepare(`
      SELECT 1 FROM team_missions m JOIN groups g ON g.id=m.group_id
      WHERE m.root=? AND m.state=? AND g.deleted_at IS NULL
        AND g.archived_at IS NULL AND g.coordinator_id=m.coordinator
    `).get(job.payload.missionId, job.kind === 'mission-plan' ? 'planning' : 'open')) {
      cancelJob(this.db, job.id)
      this.emit({ type: 'groups' })
      return
    }
    // heartbeat: rinnova il lease a ogni evento del turno (throttled) e
    // comunque ogni 30s finché il job è in volo
    let lastBeat = this.deps.now()
    const beat = () => {
      const now = this.deps.now()
      if (now - lastBeat < this.heartbeatMinMs) return
      lastBeat = now
      renewLease(this.db, job, now, this.leaseMs)
    }
    const fallback = setInterval(() => {
      if (this.deps.workAllowed?.() === false) return
      const now = this.deps.now()
      renewLease(this.db, job, now, this.leaseMs)
      lastBeat = now
    }, HEARTBEAT_FALLBACK_MS)
    fallback.unref()
    const current = () => this.deps.workAllowed?.() !== false && ownsJob(this.db, job, this.deps.now())
    const emitWithBeat = (e: SandbotEvent) => {
      if (!current()) return
      beat()
      this.emit(e)
    }
    try {
      // Keep the activity result and the acknowledgement in one commit.
      // A restart between the two would otherwise repeat a successful turn.
      let completed = false
      const finishRoutine = job.kind === 'routine-run' ? (record: () => void, reason?: RoutineTerminalFailure) => {
        deliveryTransaction(this.db, () => {
          const now = this.deps.now()
          if (this.deps.workAllowed?.() === false || !ownsJob(this.db, job, now)) throw Error('Job lease lost')
          record()
          if (reason) failTerminalRoutine(this.db, job, now, reason)
          else if (!completeJob(this.db, job, now)) throw Error('Routine job was not acknowledged')
        })
        completed = true
        if (reason) this.deps.onRoutineFailed?.(job)
      } : undefined
      const run = () => withAttempt(current, () => this.deps.runJob(job, emitWithBeat, finishRoutine))
      const mission = typeof job.payload.missionId === 'number' ? job.payload.missionId : undefined
      await inWork(workOf(this.db, job), () => inMission(mission, run))
      if (!completed && this.deps.workAllowed?.() !== false) completeJob(this.db, job, this.deps.now())
    } catch (e) {
      if (this.deps.workAllowed?.() === false) return
      if (e instanceof TurnHeldForModel) {
        // OA5 (fase onboarding-a): il turno di chat aspetta un modello — il
        // messaggio è già nel transcript; il job si TRATTIENE e riparte da
        // solo quando il modello arriva (releaseJobsHeldForModel)
        holdJobForModel(this.db, job, this.deps.now())
        return
      }
      if (e instanceof MissionPaused) {
        requeueJob(this.db, job, this.deps.now())
        return
      }
      const error = e instanceof Error ? e.message : String(e)
      const outcome = failJob(this.db, job, this.deps.now(), error)
      if (outcome === 'failed' && job.kind === 'user-message' && job.payload.initiator === undefined && !job.payload.entryId) {
        // failJob has committed and released the lease. No new transcript row.
        try {
          if (failedBeforeOpening(this.db, job.agent_id).has(job.id)) {
            this.emit({ type: 'queue-closed', agentId: job.agent_id, jobId: job.id })
          }
        } catch { /* agents:entries reconciles the wait on reconnect. */ }
      }
      if (outcome) this.deps.onError?.(job, e, outcome)
      if (outcome === 'failed' && job.kind === 'routine-run') this.deps.onRoutineFailed?.(job)
    } finally {
      clearInterval(fallback)
      if (job.payload.missionId) this.emit({ type: 'groups' })
    }
  }
}
