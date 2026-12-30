// Tool del daemon — i sottoagenti e wake_parent.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import { WAKE_SUMMARY_MAX_CHARS } from '../subagents'

/** Handing work over closes the turn, so the chat is free: what the bot still means to do in it has to be said. */
const STILL_TO_DO = { type: 'string', description: 'Only if you still have part of the request to do here right after this call: what it is' }

export const subagentsDefs: ToolDef[] = [
  {
    name: 'spawn_subagent',
    description: 'Launches a subagent in PARALLEL on a self-contained brief (own context, this chat not visible). For INDEPENDENT pieces of work. Brief: goal, boundaries, result format (min 200 characters).',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short work title (shown in the card)' },
        brief: { type: 'string', description: 'goal, boundaries, result format (min 200 characters)' },
        still_to_do: STILL_TO_DO
      },
      required: ['title', 'brief']
    }
  },
  {
    name: 'check_subagent',
    description: 'Status of one subagent: state, time left, steps, last activity; summary when done. While it runs this call WAITS for a change (max 60 s); two empty waits → close your turn: it will wake you.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Subagent id (sub_…, from the spawn)' } },
      required: ['id']
    }
  },
  {
    name: 'message_subagent',
    description: 'Sends a message to one of your subagents: if queued or working it receives it in its turn; if it had finished (done/failed) this REOPENS it on this message. Stopped and expired ones do not reopen.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Subagent id (sub_…)' },
        text: { type: 'string', description: 'The message for the subagent (updates, corrections, questions)' },
        still_to_do: STILL_TO_DO
      },
      required: ['id', 'text']
    }
  },
  {
    name: 'stop_subagent',
    description: 'Immediately stops one of your subagents: interrupts its turn and cancels its queued jobs. The batch result still arrives when the others finish.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Subagent id (sub_…)' } },
      required: ['id']
    }
  },
]

/** Like wake_parent, only in the turn of a helper: how the person follows the work without reading it. */
export const updateJobToolDef: ToolDef = {
  name: 'update_job',
  description: 'Keeps the job readable for the user. steps: 3-6 short planned steps, once, together with your first action. done: how many of them are finished, as you finish them. news: ONCE, as soon as you have a first result the user could already use. Always call it together with your next action, never alone.',
  parameters: {
    type: 'object',
    properties: {
      steps: { type: 'array', items: { type: 'string' }, description: 'The planned steps, a few words each, in the language of the user: what gets done for them, not the report back' },
      done: { type: 'integer', description: 'How many planned steps are finished' },
      news: { type: 'string', description: 'The first useful result, condensed, with what is still to be checked' }
    }
  }
}

/**
 * Fase 12 (punto 3): wake_parent NON sta in toolDefs — esiste solo nel turno
 * del FIGLIO (il loop lo aggiunge alla lista del figlio; nel padre non
 * compare e, se chiamato, riceve il rifiuto).
 */
export const wakeParentToolDef: ToolDef = {
  name: 'wake_parent',
  description: `Closes your work and delivers to the PARENT: status 'done' or 'failed', a CONDENSED summary (max ${WAKE_SUMMARY_MAX_CHARS} characters) and the path of the report you wrote. ALWAYS call it at the end, even if the brief failed.`,
  parameters: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['done', 'failed'], description: 'Final outcome' },
      summary: { type: 'string', description: 'The condensed summary for the parent, with verified links' },
      closing: { type: 'string', description: 'For the user: the result in 1-3 plain sentences. No ids, headings or steps' },
      report_path: { type: 'string', description: 'Path of the detailed report in the shared home (convention: subagents/<your id>/report.md)' }
    },
    required: ['status', 'summary']
  }
}
