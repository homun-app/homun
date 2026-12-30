// Tipi condivisi — tasks. Riesportati da src/shared/types.ts.

import type { AgentStatus } from './agent'
import type { TranscriptEntry } from './messages'

// ---- task thread (fase 8, §3bis L7) ----

/** Un task thread: lavoro lungo in un contesto separato (sotto-transcript con meta.taskId). */
export interface TaskInfo {
  id: number
  agentId: string
  title: string
  status: 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled'
  createdAt: number
  updatedAt: number
  summary: string | null
}

// ---- sottoagenti (fase 12, §L7/T5) ----

/** Un sottoagente del padre così come lo vede la UI (tabella subagents + stato live dell'agente figlio). */
export interface JobPlan { steps: string[]; done: number }

export interface SubagentInfo {
  id: string
  parentId: string
  /** se lanciato da dentro un task, i risultati tornano al task */
  parentTaskId: number | null
  /** il lotto: i figli dello stesso turno del padre si svegliano insieme */
  batchId: string
  title: string
  /** fase chat-limiti (CL5): 'stopped-loop' = fermato dal controllo anti-loop (parziale) */
  status: 'queued' | 'running' | 'done' | 'failed' | 'stopped' | 'stopped-loop' | 'expired'
  summary: string | null
  reportPath: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  deadlineAt: number
  /** stato live dell'agente figlio (paused-for-approval = "in attesa di conferma") */
  agentStatus: AgentStatus | null
  /** AH3 (fase aiutanti): i passi fatti (chiamate di strumento nel suo transcript) */
  steps: number
  /** the steps the job said it would take, and how many are done; null when it said none */
  plan?: JobPlan | null
  /**
   * AH2 (fase aiutanti): le approvazioni PENDING del figlio APERTO, lette dal
   * SUO transcript (la STESSA approvazione, nessuna copia nel DB) — la chat
   * del padre le mostra sotto la card «Aiutante». Vuoto per i figli terminali.
   */
  pendingApprovals: TranscriptEntry[]
}
