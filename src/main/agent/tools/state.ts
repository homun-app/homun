// Tool del daemon — lo stato del bot: memoria e routine.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import type { ToolExecResult, ToolTurnContext } from './types'
import { runMemoryAction } from './memory'

export const stateDefs: ToolDef[] = [
  {
    name: 'update_state',
    description: 'Modifies your state: target memory acts like the memory tool; target routine does create/update/pause/resume/delete (cron, timezone). New routines start paused.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['routine', 'memory'], description: 'What to modify' },
        action: { type: 'string', enum: ['create', 'update', 'pause', 'resume', 'delete', 'write'], description: 'Action (write: memory)' },
        id: { type: 'number', description: 'Routine id (or memory id as string)' },
        name: { type: 'string', description: 'Routine name (create)' },
        description: { type: 'string', description: 'Description' },
        prompt: { type: 'string', description: 'Prompt the routine runs' },
        schedule: { type: 'string', description: '5-field cron, e.g. "30 8 * * 1-5"' },
        trigger: { type: 'object', description: 'Schedule-type trigger from the app', additionalProperties: true },
        provenance: { type: 'string', enum: ['template', 'agent'], description: "'template' only in a template kickstart" },
        timezone: { type: 'string', description: 'Time zone, e.g. Europe/Rome' },
        activate: { type: 'boolean', description: 'true: ask approval, born active; default born paused' },
        content: { type: 'string', description: 'Memory content' },
        tier: { type: 'string', enum: ['core', 'log'], description: 'Memory tier' },
        scope: { type: 'string', enum: ['agent', 'user'], description: 'Memory scope' }
      },
      required: ['target', 'action']
    }
  },
]

/** Azione su una routine (update_state target 'routine'): validazione cron con parseCron del daemon. */
async function runRoutineAction(agentId: string, input: Record<string, unknown>, ctx: ToolTurnContext = {}): Promise<ToolExecResult> {
  const { parseCron } = await import('../../../daemon/cron')
  const { createRoutine, updateRoutine, getRoutine, deleteRoutine } = await import('../../store/db')
  const action = String(input.action ?? '')
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)

  if (action === 'create') {
    const name = str(input.name)
    const prompt = str(input.prompt)
    if (!name) return { output: 'Routine not created: the name is missing (field name).', meta: {} }
    if (!prompt) return { output: 'Routine not created: the prompt is missing.', meta: {} }
    // fase 7: trigger opzionale di tipo schedule (stessa validazione delle
    // routine utente); poll e webhook restano configurabili solo dall'utente
    let trigger: import('../../../shared/types').RoutineTrigger | null = null
    if (input.trigger !== undefined && input.trigger !== null) {
      const t = input.trigger as import('../../../shared/types').RoutineTrigger
      if (!t || typeof t !== 'object' || t.type !== 'schedule') {
        return {
          output: 'Invalid trigger: update_state accepts only schedule-type triggers (cron or "every X"); email/webhook/poll triggers are configured by the user in Settings → routines.',
          meta: {}
        }
      }
      // fase 18a (E0): gli errori di forma sono UiText — il result del tool è
      // per il MODELLO, sempre inglese (l'RPC della UI usa uiLanguage())
      const { triggerShapeErrors } = await import('../../../shared/triggers')
      const { formatUi } = await import('../../../shared/ui-text')
      const errors = triggerShapeErrors(t).map((e) => formatUi(e, 'en'))
      if (t.kind === 'cron' && !parseCron(t.cron)) errors.unshift(`invalid cron: "${t.cron}" (5 fields, e.g. "0 9 * * *")`)
      if (errors.length) return { output: `Invalid trigger: ${errors.join('; ')}.`, meta: {} }
      trigger = t
    }
    const schedule = str(input.schedule) ?? (trigger?.type === 'schedule' && trigger.kind === 'cron' ? trigger.cron : '')
    if (!trigger && (!schedule || !parseCron(schedule))) {
      return { output: `Invalid schedule: "${schedule ?? ''}" — use a 5-field cron, e.g. "0 9 * * *", or a schedule trigger.`, meta: {} }
    }
    // le routine dell'agente nascono SEMPRE in pausa; correzione A5: la
    // provenance 'template' è accettata SOLO nel turno di kickstart di un
    // template (initiator TEMPLATE_IMPORT) — da qualsiasi altro turno la
    // routine è dell'agente.
    // M3 (fase 0.3.1001): create activate:true nel turno DELL'UTENTE nasce
    // GIÀ ATTIVA dopo la card di consenso informato (ask nel gate); le
    // routine da template restano comunque in pausa, e fuori dal turno
    // dell'utente activate è ignorato
    const provenance = input.provenance === 'template' && ctx.turnInitiator === 'TEMPLATE_IMPORT' ? 'template' : 'agent'
    const activate = input.activate === true && ctx.routineActivateOk === true && provenance !== 'template'
    const r = createRoutine(agentId, name, prompt, schedule, {
      enabled: activate ? 1 : 0, provenance,
      description: str(input.description) ?? '', timezone: str(input.timezone) ?? '',
      ...(trigger ? { trigger } : {})
    })
    if (activate) {
      return {
        output: `Routine "${name}" created ACTIVE (id ${r.id}, provenance ${provenance}, schedule "${schedule || 'from trigger'}"): the user approved it with one card and it will run by itself.`,
        meta: { automation: { action: 'create', id: r.id, name, active: true } }
      }
    }
    const why = input.activate === true
      ? ' (activate ignored: the routine was not requested in a direct message from the user, so it is born paused)'
      : ''
    return {
      output: `Routine "${name}" created PAUSED (id ${r.id}, provenance ${provenance}, schedule "${schedule || 'from trigger'}"): it will not run until the user activates it with resume.${why}`,
      meta: { automation: { action: 'create', id: r.id, name } }
    }
  }

  const id = Number(input.id)
  if (!Number.isInteger(id) || id <= 0) return { output: `Invalid routine id: ${JSON.stringify(input.id)} (the numeric id from creation is required).`, meta: {} }
  if (action === 'delete') {
    const cur = getRoutine(id)
    if (!cur) return { output: `Routine ${id} not found.`, meta: {} }
    deleteRoutine(id)
    return { output: `Routine "${cur.title}" (id ${id}) deleted.`, meta: { automation: { action: 'delete', id, name: cur.title } } }
  }
  const cur = getRoutine(id)
  if (!cur) return { output: `Routine ${id} not found: check the id with the user or in Settings → routines.`, meta: {} }

  if (action === 'pause') {
    updateRoutine(id, { enabled: 0 })
    return { output: `Routine "${cur.title}" paused.`, meta: { automation: { action: 'pause', id, name: cur.title } } }
  }
  if (action === 'resume') {
    updateRoutine(id, { enabled: 1 })
    return { output: `Routine "${cur.title}" activated (schedule "${cur.schedule}").`, meta: { automation: { action: 'resume', id, name: cur.title } } }
  }
  if (action === 'update') {
    const schedule = str(input.schedule)
    if (schedule !== undefined && !parseCron(schedule)) {
      return { output: `Invalid schedule: "${schedule}" — use a 5-field cron, e.g. "0 9 * * *".`, meta: {} }
    }
    updateRoutine(id, {
      ...(str(input.name) !== undefined ? { title: str(input.name) } : {}),
      ...(str(input.prompt) !== undefined ? { prompt: str(input.prompt) } : {}),
      ...(schedule !== undefined ? { schedule } : {}),
      ...(str(input.description) !== undefined ? { description: str(input.description) } : {}),
      ...(str(input.timezone) !== undefined ? { timezone: str(input.timezone) } : {})
    })
    return { output: `Routine "${cur.title}" updated.`, meta: { automation: { action: 'update', id, name: str(input.name) ?? cur.title } } }
  }
  return { output: `Invalid routine action: "${action}" (create | update | pause | resume | delete).`, meta: {} }
}

export async function updateStateTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  if (input.target === 'memory') return runMemoryAction(agentId, input, ctx)
  if (input.target === 'routine') return runRoutineAction(agentId, input, ctx)
  return { output: `Invalid update_state target: ${JSON.stringify(input.target)} (routine | memory).`, meta: {} }
}
