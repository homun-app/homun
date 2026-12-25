// Le RPC delle routine e dei loro trigger, con la validazione completa del
// trigger e del modello proprio.
import { bindFolderWatch } from '../folder-watch'
import { routineProgress } from '../../main/store/routine-runs'
import * as store from '../../main/store/db'
import * as providers from '../../main/agent/providers'
import { suggestRoutines } from '../../main/routines'
import { parseCron } from '../cron'
import { isValidTimeZone } from '../tz'
import { nextScheduleRun, nextPollAt } from '../triggers'
import { triggerShapeErrors, manualServerPollError } from '../../shared/triggers'
import { protectGithubSecret } from '../master-keys'
import { generateWebhookToken } from '../webhooks'
import type { RoutineInfo, RoutineTrigger, ThinkingSetting } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiLanguage, uiText, formatUi, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

async function prepareWebhook(t: Extract<RoutineTrigger, { type: 'webhook' }>, previous?: RoutineTrigger | null) {
  const old = previous?.type === 'webhook' ? previous : undefined
  const { githubInput } = t as typeof t & { githubInput?: unknown }
  const clean: typeof t = { type: 'webhook', token: t.token,
    ...(t.githubSigned !== undefined ? { githubSigned: t.githubSigned } : {}),
    ...(t.onlyWhen ? { onlyWhen: { field: t.onlyWhen.field, equals: t.onlyWhen.equals } } : {}) }
  if (!t.githubSigned) {
    if (old?.githubSigned || githubInput !== undefined) throw uiError(UI.trigHookInvalid)
    return clean
  }
  if (githubInput === undefined && old?.githubSigned && old.githubSeal) {
    return { ...clean, token: old.token, githubSeal: old.githubSeal }
  }
  if (typeof githubInput !== 'string' || !/^[!-~]{32,128}$/.test(githubInput) ||
      githubInput === old?.token || githubInput === t.token) throw uiError(UI.trigHookInvalid)
  const githubSeal = await protectGithubSecret(githubInput)
  return { ...clean, token: generateWebhookToken(), githubSeal }
}

function forDisplay(row: store.Routine): store.Routine {
  if (row.trigger?.type !== 'webhook' || !row.trigger.githubSeal) return row
  const { githubSeal: _seal, ...trigger } = row.trigger
  return { ...row, trigger }
}

export function routinesMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { opts, mcp } = ctx

  /** URL del webhook di una routine (per copiarlo dalla UI). */
  const webhookUrl = (r: { id: number; trigger?: RoutineTrigger | null }): string | undefined =>
    r.trigger?.type === 'webhook' && opts.webhookPort
      ? `http://127.0.0.1:${opts.webhookPort}/hooks/${r.id}`
      : undefined

  /** Il cron della colonna schedule per un trigger (i non-cron non ne hanno: stringa vuota). */
  const cronOfTrigger = (t: RoutineTrigger | null): string =>
    t?.type === 'schedule' && t.kind === 'cron' ? t.cron : ''

  /**
   * Validazione completa di un trigger: forma (triggerShapeErrors), cron,
   * orari HH:MM e — per i connector_poll — il tool deve esistere sul server
   * del connettore ed essere in SOLA LETTURA (readOnlyHint), altrimenti il
   * trigger viene rifiutato (spec §fase 6 punto 1).
   */
  async function validateTrigger(t: RoutineTrigger): Promise<RoutineTrigger> {
    if (!t || typeof t !== 'object' || typeof t.type !== 'string') throw uiError(UI.rpcTriggerInvalidObject)
    // fase 17c/18a (E0): gli errori di forma sono UiText, si formattano qui
    // nella lingua dell'interfaccia (il result del modello in tools.ts è 'en')
    if ('githubInput' in t || (t.type !== 'webhook' && ('githubSeal' in t || 'githubSigned' in t))) throw uiError(UI.trigHookInvalid)
    const lang = uiLanguage()
    const errors = triggerShapeErrors(t).map((e) => formatUi(e, lang))
    if (t.type === 'schedule' && t.secondCron !== undefined &&
      (typeof t.secondCron !== 'string' || t.secondCron.length > 128 || !parseCron(t.secondCron))) throw uiError(UI.rpcScheduleInvalid)
    if (t.type === 'schedule' && t.kind === 'cron' && !parseCron(t.cron)) {
      errors.unshift(uiText(UI.rpcCronInvalid, { cron: t.cron }))
    }
    if (t.type === 'connector_poll') {
      const mcpMod = await mcp()
      let tools: Awaited<ReturnType<typeof mcpMod.toolsOfServer>> | null = null
      try {
        tools = await mcpMod.toolsOfServer(t.connectorId)
      } catch {
        errors.push(uiText(UI.rpcConnectorUnreachable, { id: t.connectorId }))
      }
      if (tools) {
        const tool = tools.find((x) => x.name === t.tool)
        if (!tool) errors.push(uiText(UI.rpcToolUnavailable, { tool: t.tool, id: t.connectorId }))
        else if (!tool.annotations?.readOnlyHint) {
          errors.push(uiText(UI.rpcToolNotReadOnly, { tool: t.tool }))
        }
      }
      // fase 7 (residuo 0a): poll su un server NON del catalogo → serve la
      // conferma esplicita dell'utente (readOnlyHint lì è autodichiarato)
      const server = mcpMod.listServers().find((s) => s.id === t.connectorId)
      if (server) {
        const manual = manualServerPollError(t, !!server.catalogId)
        if (manual) errors.push(formatUi(manual, lang))
      }
    }
    if (errors.length) throw uiError(UI.rpcTriggerInvalid, { errors: errors.join('; ') })
    return t
  }

  /**
   * Fase 18b (H7): validazione del modello PROPRIo di una routine — il
   * provider deve esistere (e non essere un sottoagente) e il modello non
   * può essere vuoto; altrimenti uiError. providerId nullo = bot del turno.
   */
  function routineModelPatch(m?: { providerId?: string | null; model?: string | null; thinking?: string | null }): {
    providerId: string | null
    model: string | null
    thinking: ThinkingSetting | null
  } {
    if (m === undefined) return { providerId: null, model: null, thinking: null }
    if (m.providerId === null || m.providerId === undefined || m.providerId === '') {
      return { providerId: null, model: null, thinking: null }
    }
    const p = providers.getProvider(String(m.providerId))
    if (!p) throw uiError(UI.rpcRoutineModelProvider, { provider: String(m.providerId) })
    const model = typeof m.model === 'string' ? m.model.trim() : ''
    if (!model) throw uiError(UI.rpcRoutineModelEmpty)
    const levels: ThinkingSetting[] = ['default', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
    const thinking = m.thinking && levels.includes(m.thinking as ThinkingSetting) ? (m.thinking as ThinkingSetting) : null
    return { providerId: p.id, model, thinking }
  }

  return {
    // ---- routine (la validazione della schedule è la stessa del parser cron dello scheduler) ----
    'routines:list': ([agentId]) => {
      // fase 6: prossima esecuzione calcolata dal daemon (trigger e fuso orario)
      const now = Date.now()
      const progress = routineProgress(store.db(), agentId as string | undefined)
      return store.listRoutines(agentId as string | undefined).map((r): RoutineInfo => {
        const next = r.trigger?.type === 'connector_poll' || r.trigger?.type === 'folder_watch'
          ? nextPollAt(r.last_poll ?? null, r.created_at, r.trigger.intervalMin)
          : r.trigger?.type === 'webhook' || r.trigger?.type === 'presence_return'
            ? null
            : nextScheduleRun(r, now)
        const url = webhookUrl(r)
        const status = r.trigger?.type === 'connector_poll' && r.trigger.priceWatch
          ? { priceIssues: store.getSetting<{ issues: number }>(`trigger.price.${r.id}`, { issues: 0 }).issues } : {}
        const failure = r.trigger?.type === 'folder_watch' || (r.trigger?.type === 'connector_poll' && r.trigger.pauseOnErrors)
          ? { pollFailures: store.getSetting<number>('trigger.fail.' + r.id, 0) } : {}
        return { ...forDisplay(r), ...failure, ...status, ...progress.get(r.id), next_run: next, ...(url ? { webhook_url: url } : {}) }
      })
    },
    'routines:create': ([agentId, title, prompt, schedule, model]) => {
      // fase 12 (punto 1): niente routine su un SOTTOAGENTE (non è un bot)
      const refusalUi = store.subagentRefusalUi(String(agentId ?? ''))
      // fase 17c: il rifiuto delle routine è SOLO UI (il modello vede la
      // versione inglese nei result dei tool): testo tradotto subito
      if (refusalUi) throw new Error(formatUi(refusalUi, uiLanguage()))
      if (!parseCron(String(schedule))) throw uiError(UI.rpcScheduleInvalid)
      return store.createRoutine(agentId as string, title as string, prompt as string, schedule as string,
        // fase 18b (H7): modello proprio facoltativo, stessa validazione.
        // fase risposta (sonda): l'ipc serializza undefined → null, e null
        // vale come «nessun modello proprio» (prima: TypeError su .providerId)
        model != null ? routineModelPatch(model as Parameters<typeof routineModelPatch>[0]) : {})
    },
    'routines:create-trigger': async ([agentId, title, prompt, trigger, timezone, model]) => {
      // fase 12 (punto 1): niente routine su un SOTTOAGENTE (non è un bot)
      const refusalUi = store.subagentRefusalUi(String(agentId ?? ''))
      if (refusalUi) throw new Error(formatUi(refusalUi, uiLanguage()))
      let t = trigger as RoutineTrigger
      // il webhook nasce col token generato dal server (prima della validazione:
      // il client non lo manda, la UI lo copia dopo la creazione)
      if (t?.type === 'webhook' && !t.token) t = { ...t, token: generateWebhookToken() }
      if (t?.type === 'webhook') t = await prepareWebhook(t)
      t = await validateTrigger(t)
      if (t.type === 'folder_watch') t = bindFolderWatch(String(agentId), t)
      const tz = timezone ? String(timezone) : ''
      if (tz && !isValidTimeZone(tz)) throw uiError(UI.rpcTzInvalid, { tz })
      const created = store.createRoutine(agentId as string, title as string, prompt as string, cronOfTrigger(t), {
        timezone: tz,
        trigger: t,
        // fase 18b (H7): modello proprio (validato: provider esistente, modello non vuoto)
        ...(model != null ? routineModelPatch(model as Parameters<typeof routineModelPatch>[0]) : {})
      })
      const url = webhookUrl(created)
      return { ...forDisplay(created), ...(url ? { webhook_url: url } : {}) }
    },
    'routines:update-trigger': async ([id, patch]) => {
      const p = (patch ?? {}) as { title?: string; prompt?: string; enabled?: number; paused_for_away?: number; trigger?: RoutineTrigger | null; timezone?: string; providerId?: string | null; model?: string | null; thinking?: string | null }
      const cur = store.getRoutine(id as number)
      if (!cur) throw uiError(UI.rpcRoutineNotFound)
      let final: RoutineTrigger | null | undefined
      if (p.trigger !== undefined) {
        if (!p.trigger) {
          final = null // il trigger si toglie: la routine torna al cron della colonna schedule
        } else {
          let incoming = p.trigger
          // il webhook senza token in arrivo mantiene il suo (non si rigenera a ogni modifica)
          if (incoming.type === 'webhook' && !incoming.token) {
            const old = cur.trigger?.type === 'webhook' ? cur.trigger.token : ''
            incoming = { ...incoming, token: old || generateWebhookToken() }
          }
          if (incoming.type === 'webhook') incoming = await prepareWebhook(incoming, cur.trigger)
          final = await validateTrigger(incoming)
          if (final.type === 'folder_watch') {
            const previous = cur.trigger
            const sameGrant = previous?.type === 'folder_watch' && previous.root === final.root && previous.addedAt === final.addedAt
            final = sameGrant
              ? bindFolderWatch(cur.agent_id, { ...final, identity: previous.identity }, true)
              : bindFolderWatch(cur.agent_id, final)
          }
        }
      }
      if (p.enabled && final === undefined && cur.trigger?.type === 'folder_watch') {
        bindFolderWatch(cur.agent_id, cur.trigger, true)
      }
      if (p.timezone !== undefined && p.timezone && !isValidTimeZone(p.timezone)) {
        throw uiError(UI.rpcTzInvalid, { tz: p.timezone })
      }
      // fase 18b (H7): il modello proprio si aggiorna SOLO se la patch lo tocca
      const hasModel = p.providerId !== undefined || p.model !== undefined || p.thinking !== undefined
      const modelPatch = hasModel
        ? routineModelPatch({
            providerId: p.providerId !== undefined ? p.providerId : cur.providerId,
            model: p.model !== undefined ? p.model : cur.model,
            thinking: p.thinking !== undefined ? p.thinking : cur.thinking
          })
        : null
      if (cur.trigger?.type === 'webhook' && cur.trigger.githubSigned && final !== undefined &&
          (final?.type !== 'webhook' || !final.githubSigned)) throw uiError(UI.trigHookInvalid)
      if (final !== undefined &&
          JSON.stringify(store.getRoutine(cur.id)?.trigger) !== JSON.stringify(cur.trigger)) throw uiError(UI.trigHookInvalid)
      store.updateRoutine(id as number, {
        ...(p.title !== undefined ? { title: p.title } : {}),
        ...(p.prompt !== undefined ? { prompt: p.prompt } : {}),
        ...(p.enabled !== undefined ? { enabled: p.enabled } : {}),
        ...(p.paused_for_away !== undefined ? { paused_for_away: p.paused_for_away } : {}),
        ...(p.timezone !== undefined ? { timezone: p.timezone } : {}),
        ...(final !== undefined ? { trigger: final, schedule: cronOfTrigger(final) } : {}),
        ...(modelPatch ? modelPatch : {})
      })
      const updated = store.getRoutine(id as number)
      const url = updated ? webhookUrl(updated) : undefined
      return updated ? { ...forDisplay(updated), ...(url ? { webhook_url: url } : {}) } : null
    },
    'routines:update': ([id, patch]) => {
      if (patch && typeof patch === 'object' && 'schedule' in (patch as Record<string, unknown>) && !parseCron(String((patch as Record<string, unknown>).schedule))) {
        throw uiError(UI.rpcScheduleInvalid)
      }
      const edit = patch as Parameters<typeof store.updateRoutine>[1]
      if (edit?.trigger !== undefined) {
        const previous = store.getRoutine(id as number)?.trigger
        if ((edit.trigger && ('githubInput' in edit.trigger || 'githubSeal' in edit.trigger || 'githubSigned' in edit.trigger)) || (previous?.type === 'webhook' && previous.githubSigned)) throw uiError(UI.trigHookInvalid)
      }
      if (edit?.trigger?.type === 'folder_watch') throw uiError(UI.rpcTriggerInvalidObject)
      if (edit?.enabled) {
        const cur = store.getRoutine(id as number)
        if (cur?.trigger?.type === 'folder_watch') bindFolderWatch(cur.agent_id, cur.trigger, true)
      }
      store.updateRoutine(id as number, edit)
    },
    'routines:delete': ([id]) => {
      store.deleteRoutine(id as number)
    },
    'routines:suggest': ([agentId]) => suggestRoutines(agentId as string)
  }
}
