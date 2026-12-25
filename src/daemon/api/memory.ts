import { backupStatus } from '../../main/memory/backup-status'
// Le RPC della memoria (Engramma): panoramica, elenco, ricerca, note, modello.
import * as store from '../../main/store/db'
import { db, dataDir } from '../../main/store/db'
// fase memoria-engramma (M6): la sezione Memoria legge e scrive sul motore
import * as memoryRpc from '../../main/memory/memory-rpc'
import type { ApiContext } from './context'

export function memoryMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, opts } = ctx
  return {
    // ---- memoria (fase 4): sezione nella vista dell'agente ----
    // fase memoria-engramma (M6): un'interfaccia sul motore Engramma — le
    // scritture dall'interfaccia portano l'actor homun:user (il registro dice
    // chi); gli errori portano codici e id, mai contenuti di note
    'memory:overview': async ([agentId]) => {
      const overview = await memoryRpc.memoryOverview(agentId as string, store.getSetting)
      try { overview.backups = backupStatus(dataDir()) } catch { overview.backups = null }
      return overview
    },
    'memory:list': ([agentId, opts]) => memoryRpc.memoryList(agentId as string, (opts ?? {}) as Parameters<typeof memoryRpc.memoryList>[1]),
    'memory:search': ([agentId, query, opts]) => memoryRpc.memorySearch(agentId as string, String(query ?? ''), (opts ?? {}) as { explain?: boolean }),
    'memory:note': ([agentId, id]) => memoryRpc.memoryNote(agentId as string, String(id ?? '')),
    'memory:save': async ([agentId, input]) => {
      const note = await memoryRpc.memorySave(agentId as string, input as Parameters<typeof memoryRpc.memorySave>[1])
      const { enqueueEmbedPending } = await import('../../main/memory/engine')
      enqueueEmbedPending(db(), agentId as string)
      return note
    },
    'memory:confirm': ([agentId, id]) => memoryRpc.memoryConfirm(agentId as string, String(id ?? '')),
    'memory:discard': ([agentId, id]) => memoryRpc.memoryDiscard(agentId as string, String(id ?? '')),
    'memory:delete': ([agentId, id]) => memoryRpc.memoryDelete(agentId as string, String(id ?? '')),
    'memory:restore': ([agentId, id]) => memoryRpc.memoryRestore(agentId as string, String(id ?? '')),
    'memory:purge': ([agentId, id]) => memoryRpc.memoryPurge(agentId as string, String(id ?? '')),
    // il modello NON si scarica mai da solo: solo da questo click. Correzioni
    // C8: la v0.4.2 collega l'embedder al motore APERTO (pullModel a caldo) —
    // niente più close/open dopo il download: si accoda l'incorporazione per
    // ogni agente (job memory-embed, nella corsia di ciascuno)
    'memory:model-pull': () => {
      const started = memoryRpc.startModelPull(
        (done, total) => emit({ type: 'memory', phase: 'model-pull', done, total }),
        (outcome) => {
          emit({ type: 'memory', phase: 'model-pull', done: outcome.ok ? 1 : 0, total: 1, finished: true, ...(outcome.ok ? {} : { error: outcome.error ?? 'error' }) })
          if (outcome.ok) {
            void (async () => {
              try {
                const m = await import('../../main/memory/engine')
                const st = await m.memoryEngineStatus()
                if (st.available && st.model.present) {
                  console.log('[sandbotd] memoria Engramma: modello collegato (ricerca ibrida), incorporazione in coda')
                  m.enqueueEmbedPendingAll(db(), store.listAgents().map((a) => a.id))
                  worker.poke()
                }
              } catch {
                // il collegamento non è andato: alla prossima, senza errori nei log
              }
            })()
          }
        }
      )
      return { started }
    },
    /** «Rimuovi» il modello della memoria: la memoria torna alla ricerca per testo. */
    'memory:model-remove': async () => {
      const m = await import('../../main/memory/engine')
      const r = await m.removeMemoryModel(dataDir())
      return r
    }
  }
}
