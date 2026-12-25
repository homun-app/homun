// Tool del daemon — i task del bot.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import { formatTaskDone } from '../../../shared/agent-message'
import type { ToolExecResult, ToolTurnContext } from './types'

export const tasksDefs: ToolDef[] = [
  {
    name: 'create_task',
    description: 'Opens a TASK for long work in its own thread and context (it does NOT see this chat: the brief carries goal, constraints, sources). It starts when the turn ends; ask_user still reaches the user.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short task title (shown in the card in chat)' },
        brief: { type: 'string', description: 'The complete task with the necessary context: it is all the task will see of this conversation' }
      },
      required: ['title', 'brief']
    }
  },
  {
    name: 'update_task',
    description: 'Closes one of your tasks with the outcome: status done or failed plus a BRIEF summary, which returns to the main chat. ALWAYS close a task when it ends (or fails).',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Task id (from creation with create_task)' },
        status: { type: 'string', enum: ['done', 'failed'], description: 'Final outcome' },
        summary: { type: 'string', description: 'Brief summary: result, key data, obstacles' }
      },
      required: ['id', 'status', 'summary']
    }
  },
]

export async function updateTaskTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 8 (§3bis L7): chiusura del task — il summary torna alla chat
  // principale come job TASK_DONE (il bot riferisce in un messaggio breve)
  const id = Number(input.id)
  const status = input.status === 'failed' ? 'failed' : input.status === 'done' ? 'done' : null
  if (!Number.isInteger(id) || id <= 0 || !status) {
    return { output: 'Invalid update_task: id, status ("done" | "failed") and summary are required.', meta: {} }
  }
  const { getTask, updateTask, db } = await import('../../store/db')
  const { enqueueJob } = await import('../../store/jobs')
  const t = getTask(id)
  if (!t) return { output: `Task ${id} not found.`, meta: {} }
  // correzione B3: solo task PROPRI (chiudere il task di un altro bot
  // manderebbe il summary nella SUA chat, senza le protezioni di
  // send_to_agent) e, dentro un task, solo quello CORRENTE
  if (t.agent_id !== agentId) {
    return { output: `Task #${id} is not yours: you cannot close it. If needed, talk to the user or the bot that opened it.`, meta: {} }
  }
  if (ctx.taskId !== undefined && ctx.taskId !== id) {
    return { output: `You are in task no. ${ctx.taskId}: from here you can close ONLY that one (update_task with id ${ctx.taskId}).`, meta: {} }
  }
  if (ctx.taskChoice && ctx.taskId === undefined) {
    const { visible, requested } = ctx.taskChoice
    const namesake = !requested.length && visible.some(other => other !== id &&
      getTask(other)?.title.trim().normalize('NFC').toLowerCase() === t.title.trim().normalize('NFC').toLowerCase())
    if (!visible.includes(id) || namesake || requested.length > 1 || (requested.length === 1 && requested[0] !== id)) {
      return { output: 'No task changed. Ask the user for one visible open task number (#ID) before closing it.', meta: { denied: true } }
    }
  }
  if (t.status === 'done' || t.status === 'failed' || t.status === 'cancelled') {
    return { output: `Task "${t.title}" is already ${t.status}: it does not reopen.`, meta: {} }
  }
  const summary = String(input.summary ?? '')
  updateTask(id, { status, ...(summary ? { summary } : {}) })
  const now = Date.now()
  enqueueJob(db(), {
    agentId: t.agent_id,
    kind: 'user-message',
    payload: {
      // correzione B1: il summary in un blocco EVIDENZA delimitato, con il
      // tag di chiusura neutralizzato (il task può aver letto testo
      // esterno) — come per <messaggio_da_agente>
      text: [
        formatTaskDone(t.title, id, status, summary),
        // fase risposta: la risposta all'utente è il testo normale della
        // risposta finale, non più una chiamata di strumento
        'The task has ended: write the user a SHORT final reply about the outcome and at most one next step, without repeating all the work.'
      ].join('\n'),
      initiator: 'TASK_DONE',
      // taskRef (NON taskId): il loop filtra le entry dei task per
      // meta.taskId e questo messaggio deve restare nella chat principale
      extraMeta: { taskTitle: t.title, taskRef: id },
      // correzione B1: l'origine del task arriva anche al turno TASK_DONE
      // (automatic → outbox/tetto urgent; untrusted → niente auto-review)
      ...(t.automatic ? { automatic: true } : {}),
      ...(t.untrusted ? { untrusted: true } : {})
    },
    runAt: now,
    now
  })
  return { output: `Task "${t.title}" closed (${status}): the summary returned to the main chat, which will report to the user.`, meta: { task: id } }
}
