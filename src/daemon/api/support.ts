// Lo stato di modulo e gli aiutanti condivisi dai metodi RPC del daemon: il
// percorso di eliminazione dura dei bot, la pulizia dei rimossi e il
// checkpoint del WAL dopo un oblio.
import { deliveryTransaction } from '../../main/store/delivery'
import {
  addGroupMessage, cancelMissionTurns, cancelWaitingTurns, closeAfterWaiting, ensureGroupCoordinator, getGroupCursor, groupMessages, groupsOfMember, publicGroupMessage, scheduleTurnsForMessage
} from '../../main/store/groups'
import { missionRoot } from '../../main/store/mission-context'
import { coordinatorNowText } from '../../main/agent/group-turns'
import { cancelAgentJobs } from '../../main/store/jobs'
// fase prove-rilascio (A): il checkpoint del WAL con l'esito letto (dopo l'oblio)
import { checkpointTruncate, type CheckpointResult } from '../../main/store/checkpoint'
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import * as loop from '../../main/agent/loop'
import type { SandbotEvent } from '../../shared/types'

export type Emitter = (e: SandbotEvent) => void

/** Gives the team an active coordinator if it lost its own, and says so in the team. */
export function keepCoordinator(groupId: number): boolean {
  const { changed, coordinatorId } = ensureGroupCoordinator(groupId)
  if (!changed || !coordinatorId) return false
  addGroupMessage({
    groupId, authorKind: 'system', authorId: null, authorName: 'sistema',
    text: coordinatorNowText(store.getAgent(coordinatorId)?.name ?? coordinatorId)
  })
  return true
}

/** The bot is back: a team that had nobody else to lead it may need it now. */
export function bringBackAgent(id: string, mode: 'archive' | 'delete', emit: Emitter): void {
  const changed = deliveryTransaction(db(), () => {
    if (mode === 'archive') store.setAgentArchived(id, null)
    else store.setAgentDeleted(id, null)
    return groupsOfMember(id).map((g) => keepCoordinator(g.id)).includes(true)
  })
  if (changed) emit({ type: 'groups' })
  emit({ type: 'agents' })
}

// Keep mission outcomes, outstanding work and the reversible agent flag
// consistent. Interrupting the loop and notifying clients wait for commit.
export function retireAgent(id: string, mode: 'archive' | 'delete', emit: Emitter): void {
  const database = db()
  const changed = deliveryTransaction(database, () => {
    const now = Date.now()
    if (mode === 'archive') store.setAgentArchived(id, now)
    else store.setAgentDeleted(id, now)
    store.pauseRoutinesOfAgent(id)
    const affected = cancelMissionTurns(database, id, now)
    const waiting = cancelWaitingTurns(id, now)
    const unread = new Map(waiting.map((m) => [m.group_id, getGroupCursor(m.group_id, id)]))
    cancelAgentJobs(database, id)
    const elected = groupsOfMember(id).map((g) => keepCoordinator(g.id)).includes(true)
    // what the user asked and nobody had started goes to who leads the team now
    for (const [group, seen] of unread) for (const m of groupMessages(group, seen)) {
      if (m.author_kind === 'user' && publicGroupMessage(group, m.id) && !missionRoot(database, group, m.root_id)) scheduleTurnsForMessage(m, () => undefined)
    }
    closeAfterWaiting(waiting)
    return affected || elected || waiting.length > 0
  })
  loop.interrupt(id)
  if (changed) emit({ type: 'groups' })
}

/**
 * K2 (fase team-bot): il percorso di eliminazione DURA di un bot — righe,
 * memoria dimenticata in coda, righe di sistema per i gruppi che eleggono
 * un nuovo coordinatore. È quello che faceva agents:delete; oggi lo chiama
 * la PULIZIA dei 30 giorni (purgeRemoved), dopo la finestra di recupero.
 */
async function hardDeleteAgent(id: string, emit: (e: import('../../shared/types').SandbotEvent) => void, worker: { poke(): void }): Promise<void> {
  loop.interrupt(id)
  cancelAgentJobs(db(), id)
  const elections = store.deleteAgent(id)
  // fase memoria-engramma (M5): memorie e storia del bot eliminato si
  // purgano IN CODA (job memory-forget-agent: la purga è lenta)
  const { enqueueForgetAgent } = await import('../../main/memory/engine')
  enqueueForgetAgent(db(), id)
  worker.poke()
  // fase 16b (S1.1): i gruppi che hanno eletto un nuovo coordinatore
  // ricevono la riga di sistema nel gruppo
  if (elections.length) {
    const groups = await import('../../main/store/groups')
    for (const el of elections) {
      const name = store.getAgent(el.coordinatorId)?.name ?? el.coordinatorId
      groups.addGroupMessage({
        groupId: el.groupId, authorKind: 'system', authorId: null, authorName: 'sistema',
        text: coordinatorNowText(name)
      })
    }
    emit({ type: 'groups' })
  }
  emit({ type: 'agents' })
}

/** K2: la finestra di recupero dell'eliminazione (30 giorni, come il cestino del Mac). */
export const REMOVED_RETENTION_MS = store.REMOVED_RETENTION_MS

/**
 * K2: la pulizia dei rimossi — i bot e i team eliminati da più di 30 giorni
 * si cancellano DAVVERO (percorso duro). Il tempo passa da `now` (orologio
 * finto nei test); il tick del daemon la chiama ogni 30 s, la SQL è leggera.
 */
export async function purgeRemoved(opts: {
  emit: (e: import('../../shared/types').SandbotEvent) => void
  worker: { poke(): void }
  now?: number
}): Promise<{ agents: number; groups: number }> {
  const now = opts.now ?? Date.now()
  let agents = 0
  for (const id of store.expiredRemovedAgentIds(now)) {
    await hardDeleteAgent(id, opts.emit, opts.worker)
    agents++
  }
  let groups = 0
  if (true) {
    const groupsMod = await import('../../main/store/groups')
    for (const gid of groupsMod.expiredRemovedGroupIds(now, REMOVED_RETENTION_MS)) {
      groupsMod.deleteGroup(db(), gid)
      groups++
    }
  }
  if (agents) opts.emit({ type: 'agents' })
  if (groups) opts.emit({ type: 'groups' })
  // fase prove-rilascio (A — decisione di Fabio del 4/12): «dimenticato» vale
  // anche per i FILE di SQLite. Dopo le DELETE le immagini vecchie delle pagine
  // (i messaggi del bot, i testi del team) restano nel WAL: checkpoint TRUNCATE
  // sulla connessione di questo processo. VACUUM non serve: secure_delete ha
  // già azzerato le pagine nel file principale. Se il WAL era occupato e il
  // checkpoint è rimasto in sospeso, si riprova QUI a ogni pulizia finché riesce.
  if (agents || groups || store.getSetting<boolean>(FORGET_CHECKPOINT_PENDING, false)) checkpointAfterForget()
  return { agents, groups }
}

/** Il flag persistente «checkpoint dopo l'oblio in sospeso» (database occupato: si riprova). */
export const FORGET_CHECKPOINT_PENDING = 'removed.forgetCheckpointPending'

/**
 * Il checkpoint del WAL dopo l'oblio, con l'esito letto: SQLite NON lancia se
 * un altro processo (il main) tiene aperta una lettura — risponde busy = 1 e
 * il WAL NON è troncato. Allora il flag resta acceso e si riprova alla
 * prossima pulizia e all'avvio del demone (retryForgetCheckpoint), finché
 * riesce. Il flag si spegne PRIMA del tentativo: così la riga del setting
 * «fatto» non riscrive niente nel WAL dopo il troncamento. Nel log solo
 * l'esito e i numeri: nessun testo, nessun id di bot.
 */
export function checkpointAfterForget(): CheckpointResult {
  if (store.getSetting<boolean>(FORGET_CHECKPOINT_PENDING, false)) store.setSetting(FORGET_CHECKPOINT_PENDING, false)
  const r = checkpointTruncate(db())
  if (r.ok) {
    console.log(`[sandbotd] checkpoint dopo l'oblio: fatto (busy ${r.busy}, log ${r.log}, checkpointed ${r.checkpointed})`)
    return r
  }
  store.setSetting(FORGET_CHECKPOINT_PENDING, true)
  console.warn(`[sandbotd] checkpoint dopo l'oblio in sospeso: database occupato (busy ${r.busy}, log ${r.log}, checkpointed ${r.checkpointed}), riprovo alla prossima pulizia`)
  return r
}

/** All'avvio del demone: un checkpoint rimasto in sospeso si riprova subito (idempotente). */
export function retryForgetCheckpoint(): void {
  if (!store.getSetting<boolean>(FORGET_CHECKPOINT_PENDING, false)) return
  checkpointAfterForget()
}
