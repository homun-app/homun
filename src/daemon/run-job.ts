// Esecuzione dei job della coda: mappa user-message/routine-run su un turno
// runTurn. Ripresa R1: al PRIMO tentativo l'id dell'entry che apre il turno
// viene salvato nel payload del job (payload.entryId) prima di chiamare il
// modello; ai tentativi successivi (entryId già presente) torna indietro come
// `resume`, così il turno riprende dal transcript invece di ripetere.
// Fase 6: le routine scattate da un trigger portano l'evento nel payload:
// entra nel prompt nel blocco <evento> come evidenza (dato, non istruzione).
import { afterDeliveryCommit, calendarWatchKey, routineSourceKey } from '../main/store/delivery'
import { guessEventStart } from '../shared/triggers'
import { currentMission } from '../main/store/mission-context'
import { assertAttempt } from '../main/store/attempt'
import type { DatabaseSync } from 'node:sqlite'
import { setJobEntryId, markJobHeldUntil, type Job, type RoutineTerminalFailure } from '../main/store/jobs'
import { runTurn, interrupt, type RunTurnOptions } from '../main/agent/loop'
import { runGroupTurnJob, defaultArmTimeout } from './group-runner'
import { formatTriggerEvent } from '../shared/triggers'
import type { SandbotEvent, TriggerEventPayload } from '../shared/types'

type Emitter = (e: SandbotEvent) => void
type RunTurnFn = typeof runTurn

/**
 * L'apertura del turno di una routine a schedule (fase 17b correzioni, B4):
 * funzione PURA, la usano il job runner e l'eval, così la storia dell'eval è
 * identica a ciò che produce il codice. Il titolo e il prompt li ha scritti
 * l'utente (o il bot nella sua lingua): chi li traduce lo fa prima di chiamare.
 */
export function routineOpening(title: string, prompt: string, late?: string): string {
  return `[recurring routine: ${title}] ${prompt}${late ? '\n\n' + late : ''}`
}

import { currentFolderWatch } from './folder-watch'
import { LATE_RUN_MS, lateRunInstruction, whenLabel } from './routine-lateness'

function routineStillCurrent(db: DatabaseSync, job: Job, event: TriggerEventPayload | undefined, now: number): boolean {
  const { routineId, prompt, calendarWatch, routineSource } = job.payload
  // Older payloads and direct runs have no automatic source binding.
  if (event?.source !== 'calendar_event' && event?.source !== 'webhook' && routineSource === undefined) return event?.source !== 'folder_watch'
  if (typeof routineId !== 'number') return false
  const row = db.prepare(`SELECT prompt, trigger_json, schedule, timezone FROM routines
    WHERE id=? AND agent_id=? AND enabled=1`).get(routineId, job.agent_id)
  if (!row || row.prompt !== prompt) return false
  try {
    const trigger = typeof row.trigger_json === 'string' ? JSON.parse(row.trigger_json) : null
    if (event?.source === 'webhook' && routineSource === undefined) {
      return trigger?.type === 'webhook' && !trigger.githubSigned
    }
    if (event?.source === 'folder_watch' || trigger?.type === 'folder_watch') {
      if (event?.source !== 'folder_watch' || trigger?.type !== 'folder_watch' ||
          !currentFolderWatch(job.agent_id, routineId, trigger, job.payload.folderRevision)) return false
    }
    if (event?.source !== 'calendar_event') {
      return routineSource === routineSourceKey({ trigger, schedule: String(row.schedule), timezone: String(row.timezone ?? '') })
    }
    const start = event.at ?? guessEventStart(event.data)
    if (typeof start !== 'number' || !Number.isFinite(start)) return false
    const key = calendarWatchKey(trigger)
    // Older queued reminders have no source fingerprint.
    if (!key || (calendarWatch !== undefined && key !== calendarWatch)) return false
    // A zero-minute reminder is due at the start, so allow that minute
    // for the worker tick. Advance reminders expire when the event begins.
    return now < start + (trigger.offsetMinutes === 0 ? 60000 : 0)
  } catch {
    return false
  }
}

/** Runner dei job per il worker (runTurn iniettabile nei test). */
export function makeJobRunner(db: DatabaseSync, runTurnFn: RunTurnFn = runTurn) {
  return async (job: Job, emit: Emitter, finishRoutine?: (record: () => void, reason?: RoutineTerminalFailure) => void): Promise<void> => {
    if (job.kind === 'mission-quality') {
      if (job.attempts === 1) {
        const { reviewDelivery } = await import('./mission-quality')
        await reviewDelivery(db, job)
      }
      return
    }
    if (job.kind === 'mission-plan') {
      // A stale lease must never trigger another paid planning call.
      if (job.attempts === 1) {
        const { proposeMissionPlan } = await import('./mission-plan')
        await proposeMissionPlan(db, job)
      }
      return
    }
    // entryId presente → tentativo successivo: ripresa dal transcript.
    // OA5 (fase onboarding-a): il messaggio di un job trattenuto per il
    // modello è già nel transcript e la riga «serve un modello» pure: la
    // ripresa è QUIET (niente notice di ripresa)
    const opts: RunTurnOptions = typeof job.payload.entryId === 'number'
      ? { resume: { entryId: job.payload.entryId, ...(job.payload.heldForModel ? { quiet: true, heldUntil: markJobHeldUntil(db, job), workedBeforeWait: job.payload.unstarted !== true } : {}) } }
      : {}
    // al primo tentativo l'id dell'entry utente finisce nel payload del job
    const onTurnEntry = (entryId: number): void => setJobEntryId(db, job.id, entryId)
    if (job.kind === 'user-message') {
      // D2 (fase deleghe): la delega ferma dalla CODA PIENA del destinatario
      // aspetta fuori dalla coda — ogni 2 minuti ritenta, al massimo 30: se
      // la coda si è liberata consegna come una delega normale (segue sotto),
      // se non si libera più il messaggio torna al MITTENTE come «non
      // consegnato» e il job finisce senza girare nessun turno
      if (job.payload.delegationRetry === true) {
        const { pendingUserMessages, postponeJob, enqueueJob, MAX_USER_MESSAGE_QUEUE, DELEGATION_RETRY_STEP_MS, DELEGATION_RETRY_MAX_MS } = await import('../main/store/jobs')
        if (pendingUserMessages(db, job.agent_id) >= MAX_USER_MESSAGE_QUEUE) {
          if (Date.now() >= job.created_at + DELEGATION_RETRY_MAX_MS) {
            const fromAgentId = String(job.payload.fromAgentId ?? '')
            const toAgentName = String(job.payload.fromAgentName ?? job.agent_id)
            if (fromAgentId) {
              enqueueJob(db, {
                agentId: fromAgentId,
                kind: 'user-message',
                payload: {
                  text: `[delegation undelivered] Your message to "${toAgentName}" was NOT delivered: their queue stayed full for 30 minutes and the message was dropped. Tell the user it did not go through; do not silently retry.`,
                  initiator: 'DELEGATION_UNDELIVERED'
                },
                runAt: Date.now(), now: Date.now()
              })
            }
            return
          }
          postponeJob(db, job.id, Date.now() + DELEGATION_RETRY_STEP_MS)
          return
        }
      }
      const p = job.payload as {
        text: string; images?: string[]; respondedTo?: number; initiator?: string
        // fase 7: messaggio di un altro bot (§3bis L8) — entra come evidenza
        fromAgentId?: string; fromAgentName?: string; hop?: number
        // Q3 (fase squadra): il filo della delega e la risposta collegata
        threadId?: string; autoReply?: boolean
        // D3 (fase deleghe): 'request' (delega/domanda) o 'result' (risposta
        // collegata) — un turno nato da un result non risponde da solo
        messageType?: 'request' | 'result'
        // D1 (fase deleghe): delega nata in un turno dell'utente (o sua
        // risposta collegata): non consuma il limite orario della coppia
        userRequested?: boolean
        // fase 7 (correzione A3): la catena eredita l'automaticità del mittente
        automatic?: boolean
        // fase 8 (correzione B1): l'origine del task arriva anche al TASK_DONE
        untrusted?: boolean
        // fase 12 (punto 5): il turno parte GIÀ contaminato (un figlio del lotto
        // ha letto contenuti non fidati) — lift F8 sui tool con effetti
        contaminated?: boolean
        // fase 7: meta extra del messaggio che apre il turno (es. templateName)
        extraMeta?: Record<string, unknown>
        // fase pagine (G2/G6): la pagina della libreria che l'utente sta leggendo
        readingPage?: import('../shared/types').ReadingPageMeta
        // Q1 (fase squadra): il turno appartiene a questa squadra (la delega
        // tra membri lo decide all'invio)
        squadId?: number
      }
      // correzione A3: le opzioni derivate dal payload vengono DOPO `opts`, così
      // sopravvivono anche alla ripresa (payload.entryId): una catena automatica
      // resta tale anche dopo un crash a metà turno
      await runTurnFn(job.agent_id, p.text, emit, p.images, {
        source: 'user', onTurnEntry, ...opts,
        ...(p.respondedTo !== undefined ? { respondedTo: p.respondedTo } : {}),
        ...(p.initiator ? { initiator: p.initiator } : {}),
        ...(p.fromAgentId && p.fromAgentName && typeof p.hop === 'number'
          ? {
              agentMessage: {
                fromAgentId: p.fromAgentId, fromAgentName: p.fromAgentName, hop: p.hop,
                ...(p.threadId ? { threadId: p.threadId } : {}),
                ...(p.autoReply ? { autoReply: true } : {}),
                ...(p.messageType ? { messageType: p.messageType } : {}),
                ...(p.userRequested ? { userRequested: true } : {})
              }
            }
          : {}),
        ...(p.automatic ? { automatic: true } : {}),
        ...(p.untrusted ? { untrusted: true } : {}),
        ...(p.contaminated ? { contaminated: true } : {}),
        ...(p.initiator === undefined
          ? { extraMeta: { ...p.extraMeta, queueJobId: job.id } }
          : p.extraMeta ? { extraMeta: p.extraMeta } : {}),
        ...(p.readingPage ? { readingPage: p.readingPage } : {}),
        ...(p.squadId !== undefined ? { squadId: p.squadId } : {})
      })
      return
    }
    // fase 8 (§3bis L7): il task gira nel proprio sotto-transcript (meta.taskId
    // su ogni entry). Il brief apre il turno PREFIXATO con l'identità del task:
    // il contesto è separato, ma update_task({id}) richiede di sapere il proprio id.
    // Correzione B1: l'origine del turno che ha creato il task (untrusted /
    // automatic, salvata sulla riga) vale per TUTTI i turni del task — anche
    // le continuazioni dopo ask_user o approval ripartono da qui.
    if (job.kind === 'task-run') {
      const p = job.payload as { taskId: number; brief: string; respondedTo?: number; untrusted?: boolean; automatic?: boolean; contaminated?: boolean }
      const row = db.prepare('SELECT title, untrusted, automatic FROM tasks WHERE id = ?').get(p.taskId) as
        | { title?: string; untrusted?: number; automatic?: number }
        | undefined
      // fase 12 (punto 5): un task-run può essere anche il RISVEGLIO del padre
      // (brief = <risultati_sottoagenti>) — le bandiere del payload valgono
      // COME le righe del task (B1: l'origine non si perde)
      const opening = `[task no. ${p.taskId}${row?.title ? ` "${row.title}"` : ''} — to close it: update_task with id ${p.taskId}]\n${p.brief}`
      // fase 17c (C2, MU): il testo per il modello resta inglese; l'apertura
      // che l'utente vede in chat arriva da meta.ui, nella sua lingua
      const { ui, UI } = await import('../main/ui-language')
      const openingUi = ui(UI.openTask, {
        id: p.taskId,
        hasTitle: row?.title ? 'yes' : 'no',
        ...(row?.title ? { title: row.title } : {}),
        brief: p.brief
      })
      await runTurnFn(job.agent_id, opening, emit, undefined, {
        source: 'user', taskId: p.taskId, ...opts, onTurnEntry, extraMeta: { ui: openingUi },
        ...(p.respondedTo !== undefined ? { respondedTo: p.respondedTo } : {}),
        ...(row?.untrusted || p.untrusted ? { untrusted: true } : {}),
        ...(row?.automatic || p.automatic ? { automatic: true } : {}),
        ...(p.contaminated ? { contaminated: true } : {})
      })
      return
    }
    // fase 12 (punti 3-4): il turno del FIGLIO — primo job = il brief (blocco
    // evidenza <brief>), i successivi = i messaggi del padre. La riga dice
    // untrusted/automatic (ereditati dal turno che ha lanciato, come B1).
    // status running + started_at al PRIMO turno; R1 vale così com'è (il
    // figlio è un agente con le sue entry). Un figlio già terminale (stop o
    // scadenza arrivati prima del job) non parte.
    if (job.kind === 'subagent-run') {
      const p = job.payload as { subagentId: string; first?: boolean; message?: string; byUser?: boolean; contaminated?: boolean; untrusted?: boolean; entryId?: number; squadId?: number; language?: 'it' | 'en' }
      const { getSubagent, updateSubagent, isTerminalStatus } = await import('../main/store/subagents')
      const row = getSubagent(db, p.subagentId, currentMission() ?? null)
      if (!row || row.id !== job.agent_id) return
      if (isTerminalStatus(row.status)) {
        // What the parent added arrived after the last step: the work opens again on it, as a batch of its own.
        if (p.message === undefined || (row.status !== 'done' && row.status !== 'failed')) return
        // Unless the person stopped the chat in the meantime: then nothing starts again by itself.
        const stopped = db.prepare("SELECT 1 FROM entries WHERE agent_id = ? AND kind = 'event' AND created_at >= ? AND json_extract(meta, '$.stoppedByUser') = 1 LIMIT 1").get(row.parent_id, job.created_at)
        if (stopped && !p.byUser) return
        const { newSubagentBatchId } = await import('../main/store/subagents')
        const now = Date.now()
        updateSubagent(db, row.id, { status: 'queued', batch_id: newSubagentBatchId(), parent_entry_id: row.parent_entry_id ?? undefined, woken: false, sealed: true, deadline_at: now + Math.max(60_000, row.deadline_at - row.created_at) })
        row.status = 'queued'
      }
      if (row.status === 'queued') {
        updateSubagent(db, row.id, { status: 'running', started_at: Date.now() })
        const { subagentsChanged } = await import('./subagent-ops')
        subagentsChanged(row.parent_id, emit)
      }
      // il nome del padre si legge dalla STESSA connessione del job (come le
      // righe del task): il runner non dipende dallo store globale
      const parent = db.prepare('SELECT name FROM agents WHERE id = ?').get(row.parent_id) as { name?: string } | undefined
      const agentMessage = await import('../shared/agent-message')
      // Q7 (fase squadra): il brief porta la lingua della conversazione
      const opening = p.message !== undefined && p.byUser ? agentMessage.formatSubagentUserMessage(p.message)
        : p.message !== undefined && parent
        ? agentMessage.formatSubagentParentMessage(parent.name ?? row.parent_id, p.message)
        : agentMessage.formatSubagentBrief(row.title, row.brief, p.language)
      await runTurnFn(row.id, opening, emit, undefined, {
        source: 'user',
        subagent: { id: row.id, parentId: row.parent_id },
        ...opts,
        onTurnEntry,
        ...(row.untrusted || p.untrusted ? { untrusted: true } : {}),
        // a job that had read outside content opens again with that mark
        ...(p.contaminated || row.contaminated ? { contaminated: true } : {}),
        ...(row.automatic ? { automatic: true } : {}),
        ...(p.squadId !== undefined ? { squadId: p.squadId } : {})
      })
      return
    }
    // fase 10 (§3): il turno di gruppo gira nel contesto del MEMBRO, con la
    // sua apertura (blocco evidenza), la scadenza dei 5 minuti e l'esito nel
    // registro (SENT | PASS | TIMEOUT | CANCELLED | ERROR | SKIPPED)
    if (job.kind === 'group-turn') {
      if (typeof job.payload.attachmentRoot === 'number') {
        if (job.attempts === 1) {
          const { attachmentTurn } = await import('./attachment-turn')
          await attachmentTurn(Number(job.payload.groupId), job.payload.attachmentRoot, job.agent_id, job.id)
        } else {
          db.prepare("UPDATE private_posts SET status='failed' WHERE job=? AND status='pending'").run(job.id)
        }
        emit({type:'groups'})
        return
      }
      await runGroupTurnJob(
        db,
        { runTurn: runTurnFn, interrupt, now: Date.now, armTimeout: defaultArmTimeout },
        job,
        emit
      )
      return
    }
    // fase memoria-engramma (M1) · correzioni (C7): embedPending in fondo
    // alla coda — il job gira nella corsia dell'agente che ha scritto (mai
    // durante un suo turno) e incorpora le celle DI QUELL'AGENTE
    // (bot-<id>, storia-<id> e utente), non tutte a ogni giro
    if (job.kind === 'memory-embed') {
      const { embedCellsOfAgent, embedPendingCountOfAgent } = await import('../main/memory/engine')
      await embedCellsOfAgent(job.agent_id)
      // D4 (fase deleghe): il lavoro è finito DAVVERO quando non RESTA niente
      // da incorporare (il conteggio, col modello presente) — solo allora la
      // bandiera «sporco» si toglie e il tick smette di chiedere job per
      // questo bot (col modello assente non si sa: la bandiera resta, si
      // riprova al prossimo giro)
      if (await embedPendingCountOfAgent(job.agent_id) === 0) {
        const { clearEmbedDirty } = await import('../main/memory/embed-dirty')
        try {
          clearEmbedDirty(db, job.agent_id)
        } catch { /* niente store: si riprova al prossimo giro */ }
      }
      return
    }
    // fase memoria-engramma (M5): un messaggio della conversazione entra
    // nella cella storia — in coda, nella corsia dell'agente (dopo il turno).
    // Correzioni C1: il payload è SOLO { entryId }; testo, kind e tainted
    // (meta.contaminated) li legge il job dal DB. Un entry sparito non
    // indicizza nulla e il job finisce bene.
    if (job.kind === 'memory-index-story') {
      const p = job.payload as { entryId?: number }
      if (typeof p.entryId === 'number') {
        const { runStoryIndexJob } = await import('../main/memory/history-store')
        await runStoryIndexJob(job.agent_id, p.entryId)
      }
      return
    }
    // fase memoria-engramma (M5) · correzioni (C2): il bot eliminato si
    // dimentica DAVVERO — DUE dropCell (bot-<id> e storia-<id>, lapidi
    // comprese), non una purga per nota che si fermava a 1000 e lasciava le
    // lapidi. NOT_FOUND vale «già dimenticata»: il job finisce bene. Nel log
    // solo i NUMERI del DropView, mai contenuti.
    if (job.kind === 'memory-forget-agent') {
      const { dropCellAndEvict, botCellName, storyCellName } = await import('../main/memory/engine')
      const reason = `bot ${job.agent_id} deleted`
      let notes = 0
      let forgotten = 0
      for (const name of [botCellName(job.agent_id), storyCellName(job.agent_id)]) {
        const r = await dropCellAndEvict(name, reason)
        if (r.alreadyGone) {
          forgotten++
          continue
        }
        notes += r.notes
        // scrubbed false può venire solo dalle viste vault (Homun non le
        // usa): avviso col pending, il job NON si ripete
        if (!r.scrubbed) console.warn(`[sandbotd] oblio della cella ${name}: byte ancora pendenti (${r.pending.join(', ') || 'unknown'})`)
      }
      console.log(`[sandbotd] bot ${job.agent_id} dimenticato: ${notes} note, ${forgotten}/2 celle già dimenticate`)
      return
    }
    // fase memoria-engramma (M5): le conversazioni esistenti si indicizzano
    // UNA volta, con l'avanzamento visibile nella sezione Memoria
    if (job.kind === 'memory-story-backfill') {
      const { backfillStory } = await import('../main/memory/history-store')
      const store = await import('../main/store/db')
      const only = job.payload.only === true
      const ids = only ? [job.agent_id] : store.listAgents().map((a) => a.id)
      const r = await backfillStory(ids, (done, total) => emit({ type: 'memory', phase: 'story-backfill', done, total }))
      if (!only) store.setSetting('memory.storyBackfilledAt', Date.now())
      emit({ type: 'memory', phase: 'story-backfill', done: r.indexed, total: r.indexed, finished: true })
      console.log(`[sandbotd] storia delle conversazioni indicizzata: ${r.indexed} messaggi in ${r.durationMs} ms`)
      return
    }
    const p = job.payload as { routineId: number; title: string; prompt: string; event?: TriggerEventPayload }
    // fase 16c (C5): la riga di routine_runs si apre quando il job parte e si
    // chiude con l'esito — il feed Attività legge da lì, non dai job
    const { withRoutineOutput, startRoutineRun, openRoutineAttempt, endRoutineRun, routineFailReason, routineTurnOutcome } = await import('../main/store/routine-runs')
    const runId = finishRoutine ? openRoutineAttempt(db, job, Date.now()) : startRoutineRun(db, {
      routineId: p.routineId,
      agentId: job.agent_id,
      title: p.title,
      now: Date.now()
    })
    // fase 18b (H7): il modello PROPRIo della routine si legge dalla riga
    // ALL'ESECUZIONE (non all'accodamento: la routine può cambiare in coda).
    // Vale SOLO per questo turno; le continuazioni di task usano il bot.
    // Fase 16c correzioni (R3.3): questo NON è un controllo del modello del
    // bot (quello vive SOLO in resolveAgentModel): qui si passa la ROTTA della
    // routine al turno; se il suo provider non è più attivo lo decide runTurn
    // (H7: notice routineModelUnavailable e si usa il modello del bot).
    let route: RunTurnOptions['route'] | undefined
    let timezone: string | undefined
    if (typeof p.routineId === 'number') {
      const row = db.prepare('SELECT provider_id, model, thinking, timezone FROM routines WHERE id = ?').get(p.routineId) as
        | { provider_id?: string | null; model?: string | null; thinking?: string | null; timezone?: string | null }
        | undefined
      timezone = row?.timezone ?? undefined
      if (row?.provider_id && row?.model) {
        route = {
          providerId: row.provider_id,
          model: row.model,
          ...(row.thinking ? { thinking: row.thinking as NonNullable<RunTurnOptions['route']>['thinking'] } : {})
        }
      }
    }
    // fase 6: il turno di un trigger parte dall'evento (evidenza nel blocco
    // delimitato <evento>); le routine a schedule restano come prima.
    // Fase 8 (punto 1): il flag dice al loop che il testo che apre il turno
    // viene da un evento esterno — l'auto-review non lo tocca
    // Measured here and not when queued: the wait behind other work counts too.
    const startedAt = Date.now()
    const dueAt = job.payload.dueAt
    const due = typeof dueAt === 'number' && startedAt - dueAt >= LATE_RUN_MS ? dueAt : null
    const text = p.event
      ? formatTriggerEvent(p.title, p.prompt, p.event)
      : routineOpening(p.title, p.prompt, due !== null ? lateRunInstruction(due, startedAt, timezone) : undefined)
    // fase 17c (C2, MU): l'apertura della routine in chat si mostra tradotta;
    // il testo che legge il modello resta quello di sopra (inglese). Fase 17c
    // correzioni (D1): anche l'apertura con evento ha la sua bolla tradotta
    // (open.triggerEvent) — il blocco <evento> grezzo NON entra nella bolla.
    // Un payload vecchio SENZA kind non riceve meta.ui: mostra il content
    // com'è (niente migrazione, niente crash).
    // M2 (fase 0.3.1001): il turno di routine porta initiator 'ROUTINE' e il
    // titolo in meta — in chat è una riga di sistema («⏱ Routine «titolo»»),
    // mai un fumetto dell'utente
    const { ui, UI, uiLanguage } = await import('../main/ui-language')
    const openingUi = !p.event
      ? ui(UI.openRoutine, { title: p.title, prompt: p.prompt })
      : p.event.kind
        ? ui(UI.openTriggerEvent, {
          title: p.title,
          kind: p.event.kind,
          ...(p.event.item ? { item: p.event.item, withItem: 'yes' } : { withItem: 'no' })
        })
        : null
    // A recorded attempt is not evidence that the remote action failed.
    // Stop this occurrence before a resumed turn can issue a different write.
    let entry = job.payload.entryId
    // A resumed turn normally has no new opening, so only an explicit
    // skip from the loop can classify an early exit without a terminal.
    let skipped: 'other' | 'cancelled' | null = null
    const turnOutcome = () => (finishRoutine && typeof entry === 'number'
      ? routineTurnOutcome(db, job, entry) : null) ?? skipped
    const settleTurn = (outcome: ReturnType<typeof turnOutcome>) => {
      if (!finishRoutine || !outcome) return false
      if (outcome === 'ok' || outcome === 'input_requested') {
        finishRoutine(() => endRoutineRun(db, runId, outcome, null, Date.now()))
      } else if (outcome === 'cancelled') finishRoutine(() => endRoutineRun(db, runId, 'cancelled', 'cancelled', Date.now()))
      else finishRoutine(() => endRoutineRun(db, runId, 'failed', outcome, Date.now()), outcome)
      return true
    }
    // A later pause or edit can stop pending work, but cannot undo a
    // recorded outcome whose worker acknowledgement was interrupted.
    if (settleTurn(turnOutcome())) return
    if (!routineStillCurrent(db, job, p.event, Date.now())) {
      const cancel = () => endRoutineRun(db, runId, 'cancelled', 'cancelled', Date.now())
      if (finishRoutine) finishRoutine(cancel)
      else cancel()
      return
    }
    try {
      await withRoutineOutput(job, runId, () => runTurnFn(job.agent_id, text, emit, undefined, {
        source: 'routine', title: p.title, initiator: 'ROUTINE', ...opts,
        onTurnEntry: id => {
          onTurnEntry(id)
          afterDeliveryCommit(db, () => { entry = id })
        },
        onRoutineSkipped: reason => { skipped = reason === 'no-model' ? 'other' : 'cancelled' },
        ...(p.event ? { externalEvent: true } : {}),
        extraMeta: { ...(openingUi ? { ui: openingUi } : {}), routineTitle: p.title,
          ...(due !== null ? { routineLate: whenLabel(due, startedAt, timezone, uiLanguage()) } : {}) },
        ...(route ? { route } : {})
      }))
    } catch (e) {
      // il motivo è un CODICE: mai il testo grezzo del provider nello storico
      if (settleTurn(turnOutcome())) return
      assertAttempt()
      const reason = routineFailReason(e)
      endRoutineRun(db, runId, reason === 'cancelled' ? 'cancelled' : 'failed', reason, Date.now())
      throw e
    }
    if (settleTurn(turnOutcome())) return
    const record = () => endRoutineRun(db, runId, 'ok', null, Date.now())
    if (finishRoutine) finishRoutine(record)
    else record()
  }
}
