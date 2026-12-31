// Tool del daemon — lo stato del bot: memoria e routine.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import type { ToolExecResult, ToolTurnContext } from './types'
import { runMemoryAction } from './memory'
import { ownRoutines } from '../own-routines'
import { createTiming } from '../update-state'
import { describeTrigger } from '../../../shared/cron-human'
import { uiLanguage } from '../../ui-language'

export function offerTeamActions(tool: ToolDef): ToolDef {
  if (tool.name !== 'update_state') return tool
  const properties = tool.parameters.properties as Record<string, { enum?: string[] }>
  return { ...tool, parameters: { ...tool.parameters, properties: {
    ...properties,
    target: { ...properties.target, enum: [...(properties.target?.enum ?? []), 'member_model'] },
    action: { ...properties.action, enum: [...(properties.action?.enum ?? []), 'delegate', 'change_model', 'follow_main'] },
    recipient: { type: 'string', description: 'Exact teammate name. For delegate include name, prompt, five-field cron schedule and timezone. For member_model use change_model with provider and model, or follow_main without either.' },
    provider: { type: 'string', description: 'Exact name or ID of a connected provider' },
    model: { type: 'string', description: 'Exact model ID on that provider' }
  } } }
}

/** The person reads the time that was saved, so a wrong one shows. */
const TELL_WHEN = '; tell the user exactly this time'
/** Text written before a tool call never reaches the person: what was found while preparing the routine got lost that way. */
const TELL_FOUND = ' The user has not seen anything you wrote earlier in this turn: your final message must include what you already found for them.'

export const stateDefs: ToolDef[] = [
  {
    name: 'update_state',
    description: 'Memory, routines (paused by default), delivery_zone. draft_poll prepares MCP review.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['routine', 'memory', 'delivery_zone'] },
        action: { type: 'string', enum: ['draft_poll', 'create', 'update', 'pause', 'resume', 'delete', 'write'], description: 'write for memory' },
        id: { type: 'number', description: 'Routine or memory id' },
        name: { type: 'string', description: 'Routine name (create)' },
        description: { type: 'string' },
        prompt: { type: 'string', description: 'Prompt the routine runs (each run sees its latest reports)' },
        schedule: { type: 'string', description: 'Cron: minute hour day month weekday. Fridays at 16:00 is "0 16 * * 5"' },
        trigger: { type: 'object', description: 'Schedule or draft_poll {type:connector_poll,connectorId,tool,intervalMin,idField}. No args.', additionalProperties: true },
        provenance: { type: 'string', enum: ['template', 'agent'], description: "'template' only in a template kickstart" },
        timezone: { type: 'string', description: 'IANA zone. delivery_zone update asks before shifting delivery only. local resets.' },
        activate: { type: 'boolean', description: 'one approval, born active. Try the job first: edits ask again' },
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

  if (action === 'delegate') {
    const { saveDelegatedRoutine } = await import('../delegated-routine')
    return saveDelegatedRoutine(agentId, input, ctx.approvedRoutine)
  }
  if ('recipient' in input) return { output: 'Use delegate for another bot. Nothing changed.', meta: { denied: true } }
  if (action === 'draft_poll') {
    // Inert editor input only. Never accept access declarations or tool arguments from the model.
    const rejected = {output:'No draft saved. Use a direct user turn, a read-only connector, tool name, interval and item ID path. Leave arguments and permissions to the user.',meta:{}}
    if (!ctx.routineActivateOk || ctx.contaminated || ctx.turnInitiator || ctx.taskId || input.activate) return rejected
    const title = str(input.name)
    const prompt = str(input.prompt)
    const t = input.trigger as Record<string,unknown> | undefined
    if (!title || !prompt || title.length > 120 || prompt.length > 2000 || /[\r\n]/.test(title + prompt)
      || !t || t.type !== 'connector_poll' || Object.keys(t).some(k=>!['type','connectorId','tool','intervalMin','idField'].includes(k))
      || typeof t.connectorId !== 'string' || !/^[\w-]{1,100}$/.test(t.connectorId)
      || typeof t.tool !== 'string' || !t.tool.startsWith('mcp__'+t.connectorId+'__') || !/^[\w-]{8,200}$/.test(t.tool)
      || typeof t.intervalMin !== 'number' || !Number.isInteger(t.intervalMin) || t.intervalMin < 2 || t.intervalMin > 1440
      || typeof t.idField !== 'string' || !/^(?:[\w-]{1,64}\.){0,7}[\w-]{1,64}\[\]\.[\w-]{1,64}$/.test(t.idField)) return rejected
    const {getSetting,setSetting} = await import('../../store/db')
    const key = 'routine.draft.' + agentId
    if (getSetting(key,null)) return {output:'A draft is already pending for this bot. Review or discard it in Settings → Routines.',meta:{}}
    const draft: import('../../../shared/types/routines').PollDraft = {title,prompt,trigger:{
      type:'connector_poll',connectorId:t.connectorId,tool:t.tool,intervalMin:t.intervalMin,idField:t.idField
    }}
    setSetting(key,draft)
    return {output:'Draft saved only. No routine created or tool called. Ask the user to review the tool, arguments and permissions in Settings → Routines before creating it.',meta:{}}
  }

  if (action === 'create') {
    const name = str(input.name)
    const prompt = str(input.prompt)
    if (!name) return { output: 'Routine not created: the name is missing (field name).', meta: {} }
    if (!prompt) return { output: 'Routine not created: the prompt is missing.', meta: {} }
    const timing = createTiming(input)
    if ('error' in timing) return { output: timing.error, meta: {} }
    const { schedule, trigger } = timing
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
    const when = describeTrigger(trigger, schedule, uiLanguage()) + TELL_WHEN
    if (activate) {
      return {
        output: `Routine "${name}" created ACTIVE (id ${r.id}, provenance ${provenance}, schedule "${schedule || 'from trigger'}", that is: ${when}): the user approved it with one card and it will run by itself.`,
        meta: { automation: { action: 'create', id: r.id, name, active: true } }
      }
    }
    // Born paused in a turn of the user: say how the consent card is reached, or a requested routine never starts.
    const why = ctx.userTurn && provenance !== 'template'
      ? `${input.activate === true && ctx.contaminated ? ' You read outside content in this turn, so activation needs its own approval.' : ''} If the user asked for this routine to run, finish preparing it, then call resume now: the user gets a card to approve.`
      : input.activate === true
      ? ' (activate ignored: the routine was not requested in a direct message from the user, so it is born paused)'
      : ''
    return {
      output: `Routine "${name}" created PAUSED (id ${r.id}, provenance ${provenance}, schedule "${schedule || 'from trigger'}", that is: ${when}): it will not run until the user activates it with resume.${why}`,
      meta: { automation: { action: 'create', id: r.id, name } }
    }
  }

  const id = Number(input.id)
  if (!Number.isInteger(id) || id <= 0) return { output: [`Invalid routine id: ${JSON.stringify(input.id)} (the numeric id is required).`, await ownRoutines(agentId)].filter(Boolean).join('\n'), meta: {} }
  const watch = action === 'resume' ? await import('../../../daemon/folder-watch') : undefined
  // Check again after any approval, immediately before the synchronous write.
  const cur = getRoutine(id)
  if (!cur || cur.agent_id !== agentId) return { output: ['Routine not found for this bot.', await ownRoutines(agentId)].filter(Boolean).join('\n'), meta: {} }
  if (action === 'delete') {
    deleteRoutine(id)
    return { output: `Routine "${cur.title}" (id ${id}) deleted.`, meta: { automation: { action: 'delete', id, name: cur.title } } }
  }
  if (action === 'pause') {
    updateRoutine(id, { enabled: 0 })
    return { output: `Routine "${cur.title}" paused.`, meta: { automation: { action: 'pause', id, name: cur.title } } }
  }
  if (action === 'resume' && watch) {
    if (cur.trigger?.type === 'folder_watch') {
      try { watch.bindFolderWatch(agentId, cur.trigger, true) } catch {
        return { output: 'The watched folder is no longer available. Review the routine in Settings.', meta: { denied: true } }
      }
    }
    updateRoutine(id, { enabled: 1 })
    return { output: `Routine "${cur.title}" activated (schedule "${cur.schedule}", that is: ${describeTrigger(cur.trigger ?? null, cur.schedule, uiLanguage())}${TELL_WHEN}).${TELL_FOUND}`, meta: { automation: { action: 'resume', id, name: cur.title } } }
  }
  if (action === 'update') {
    const schedule = str(input.schedule)
    if (schedule !== undefined && !parseCron(schedule)) {
      return { output: `Invalid schedule: "${schedule}" — use a Cron, e.g. "0 9 * * *".`, meta: {} }
    }
    // The trigger is what runs: left there, the new schedule would change nothing.
    const timed = schedule !== undefined && cur.trigger?.type === 'schedule' ? cur.trigger : null
    if (timed?.secondCron) return { output: 'This routine runs at two times: the user changes them in Settings → Routines. Nothing was changed.', meta: {} }
    updateRoutine(id, {
      ...(timed ? { trigger: null } : {}),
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
  if (input.target === 'delivery_zone') {
    return ctx.applyDeliveryZone?.(agentId, input)
      ? { output: 'Delivery time zone updated. Routine schedules unchanged.', meta: { deliveryZoneChanged: true } }
      : { output: 'Delivery preference unchanged. A new confirmation is required.', meta: { denied: true } }
  }
  if (input.target === 'member_model') {
    const changed = await ctx.applyMemberModel?.(agentId, input)
    return changed
      ? { output: 'Model selection saved for ' + input.recipient + '.', meta: { memberModelChanged: true } }
      : { output: 'Model unchanged. The proposal is stale or unavailable. Ask again before changing it.', meta: { denied: true } }
  }
  if (input.target === 'memory') return runMemoryAction(agentId, input, ctx)
  if (input.target === 'routine') return runRoutineAction(agentId, input, ctx)
  return { output: `Invalid update_state target: ${JSON.stringify(input.target)} (routine | memory).`, meta: {} }
}
