// Le RPC dei task in coda e dei subagenti.
import { cancelAgentJobs, cancelTaskJobs } from '../../main/store/jobs'
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import * as loop from '../../main/agent/loop'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import { jobPlan } from '../../shared/job-plan'
import type { ApiContext } from './context'

export function tasksMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker } = ctx
  return {
    // ---- fase 8 (§3bis L7): task thread ----
    'tasks:list': ([agentId]) => {
      const rows = store.listTasks(typeof agentId === 'string' && agentId ? agentId : undefined)
      return rows.map((t): import('../../shared/types').TaskInfo => ({
        id: t.id, agentId: t.agent_id, title: t.title, status: t.status,
        createdAt: t.created_at, updatedAt: t.updated_at, summary: t.summary
      }))
    },
    'tasks:cancel': ([taskId]) => {
      const t = store.getTask(taskId as number)
      if (!t) throw uiError(UI.rpcTaskNotFound)
      if (t.status === 'done' || t.status === 'failed' || t.status === 'cancelled') return { ok: true }
      // prima si ferma il turno (se è quello del task), poi si tolgono i job
      // in coda e infine lo stato: le transizioni dai task chiusi sono bloccate
      loop.interruptTask(t.agent_id, taskId as number)
      cancelTaskJobs(db(), taskId as number)
      store.updateTask(taskId as number, { status: 'cancelled' })
      emit({ type: 'tasks' })
      return { ok: true }
    },

    // ---- fase 12: sottoagenti (card in chat, pannello del figlio, Ferma) ----
    'subagents:list': async ([parentId]) => {
      const { listSubagentsOf } = await import('../../main/store/subagents')
      return listSubagentsOf(db(), String(parentId ?? '')).map((r): import('../../shared/types').SubagentInfo => {
        // AH2/AH3: per il figlio APERTO si legge il transcript UNA volta —
        // le approvazioni pending per la chat del padre e i passi per la card
        const open = r.status === 'queued' || r.status === 'running'
        const entries = open ? store.getEntries(r.id) : []
        return {
          id: r.id, parentId: r.parent_id, parentTaskId: r.parent_task_id, batchId: r.batch_id, title: r.title, status: r.status,
          summary: r.summary, reportPath: r.report_path,
          createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at, deadlineAt: r.deadline_at,
          // stato live dell'agente figlio (paused-for-approval = card in attesa)
          agentStatus: store.getAgent(r.id)?.status ?? null,
          // AH3 (fase aiutanti): i PASSI fatti (le chiamate di strumento)
          steps: entries.filter((e) => e.kind === 'tool-call').length,
          plan: jobPlan(entries),
          // AH2 (fase aiutanti): le approvazioni PENDING del figlio APERTO, lette
          // dal SUO transcript — la chat del padre le mostra sotto la card
          // «Aiutante» (la STESSA approvazione, nessuna copia nel DB)
          pendingApprovals: entries.filter((e) => e.kind === 'approval' && e.meta?.status === 'pending')
        }
      })
    },
    'subagents:message': async ([id, text]) => {
      const { getSubagent, newSubagentBatchId, updateSubagent } = await import('../../main/store/subagents')
      const { formatSubagentUserMessage } = await import('../../shared/agent-message')
      const { enqueueJob } = await import('../../main/store/jobs')
      const row = getSubagent(db(), String(id ?? ''))
      const said = typeof text === 'string' ? text.trim() : ''
      if (!row || !said || row.status === 'stopped' || row.status === 'stopped-loop' || row.status === 'expired') throw uiError(UI.rpcSubagentNotFound)
      const now = Date.now()
      const over = row.status === 'done' || row.status === 'failed'
      // As in the chat: what you write takes the place of the permission it was asking for, which is not given.
      const paused = !over && loop.supersedeIfPaused(row.id, db())
      if (over) updateSubagent(db(), row.id, { status: 'queued', batch_id: newSubagentBatchId(), woken: false, sealed: true, deadline_at: now + Math.max(60_000, row.deadline_at - row.created_at) })
      const job = enqueueJob(db(), { agentId: row.id, kind: 'subagent-run', payload: { subagentId: row.id, message: said, byUser: true }, runAt: now, now })
      if (!job) throw uiError(UI.rpcSubagentNotFound)
      if (over || paused || !loop.deliverToRunningTurn(row.id, { jobId: job.id, text: formatSubagentUserMessage(said) }, db())) worker.poke()
      emit({ type: 'subagents', parentId: row.parent_id })
      return { ok: true }
    },
    'subagents:stop': async ([id]) => {
      // lo stesso di stop_subagent: interrompe il turno, cancella i job in
      // coda, chiude stopped e controlla il lotto
      const { getSubagent, closeSubagent } = await import('../../main/store/subagents')
      const { onSubagentTerminal } = await import('../subagent-ops')
      const row = getSubagent(db(), String(id ?? ''))
      if (!row) throw uiError(UI.rpcSubagentNotFound)
      loop.interrupt(row.id)
      cancelAgentJobs(db(), row.id)
      const closed = closeSubagent(db(), row.id, { status: 'stopped', finishedAt: Date.now() })
      if (closed) onSubagentTerminal(db(), row.id, emit)
      emit({ type: 'subagents', parentId: row.parent_id })
      return { ok: true }
    }
  }
}
