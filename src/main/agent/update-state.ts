// update_state (fase 4, §3ter T4): l'agente modifica il proprio stato —
// memoria (come update_memory) e routine (create/update/pause/resume/delete).
// Il verdetto dei permessi è una funzione pura: create/pause/delete sono
// sempre consentiti (una routine creata dall'agente nasce in PAUSA), resume
// e l'update di schedule/prompt su una routine ATTIVA chiedono all'utente
// (cambiano ciò che il bot eseguirà da solo in futuro).
// Fase 17c (C2): i verdetti portano anche l'UiText del motivo (la card lo
// mostra nella lingua dell'interfaccia); la schedule che l'utente vede la
// costruisce la card stessa con describeCron. automationEventText torna un
// UiText (id + nome della routine).
import { describeTrigger } from '../../shared/cron-human'
import { triggerShapeErrors } from '../../shared/triggers'
import { parseCron } from '../../daemon/cron'
import type { Routine } from '../store/db'
import type { RoutineCard, RoutineTrigger, UiText } from '../../shared/types'
import { ui } from '../ui-language'
import { UI } from '../../shared/ui-messages'
import { formatUi } from '../../shared/ui-text'
import type { UiLanguage } from '../../shared/ui-language'

/** Argomenti possibili di update_state (i campi arrivano dal modello, tutti opzionali). */
export interface UpdateStateArgs {
  target?: unknown
  action?: unknown
  id?: unknown
  name?: unknown
  description?: unknown
  prompt?: unknown
  schedule?: unknown
  timezone?: unknown
  content?: unknown
  tier?: unknown
  scope?: unknown
  /** M3 (fase 0.3.1001): crea la routine GIÀ ATTIVA con un solo consenso informato */
  activate?: unknown
  trigger?: unknown
  provenance?: unknown
}

export type StateVerdict = { kind: 'allow' } | { kind: 'ask'; reason: string; ui: UiText; routine?: RoutineCard }

/** Anteprima del prompt per la card di approvazione (una riga, troncata). */
function promptPreview(prompt: string): string {
  const one = prompt.replace(/\s+/g, ' ').trim()
  return one.length > 200 ? one.slice(0, 200) + '…' : one
}

/** When a new routine runs, or why the call is refused. The card and the write read it here, so they cannot disagree. PURE. */
export function createTiming(input: Record<string, unknown> | UpdateStateArgs): { error: string } | { schedule: string; trigger: RoutineTrigger | null } {
  const text = typeof input.schedule === 'string' && input.schedule.trim() ? input.schedule.trim() : ''
  if (input.trigger === undefined || input.trigger === null) {
    return parseCron(text) ? { schedule: text, trigger: null }
      : { error: `Invalid schedule: "${text}" — use a Cron, e.g. "0 9 * * *", or a schedule trigger.` }
  }
  const t = input.trigger as RoutineTrigger
  if (typeof t !== 'object' || t.type !== 'schedule') {
    return { error: 'Invalid trigger: update_state accepts only schedule-type triggers (cron or "every X"); email/webhook/poll triggers are configured by the user in Settings → routines.' }
  }
  if (t.secondCron !== undefined) return { error: 'Set the second time in Settings → Routines so both schedules can be reviewed.' }
  const cron = t.kind === 'cron' && typeof t.cron === 'string' ? t.cron : ''
  const errors = t.kind === 'cron' && !cron ? [] : triggerShapeErrors(t).map(e => formatUi(e, 'en'))
  if (t.kind === 'cron' && !parseCron(cron)) errors.unshift(`invalid cron: "${cron}" (5 fields, e.g. "0 9 * * *")`)
  if (errors.length) return { error: `Invalid trigger: ${errors.join('; ')}.` }
  if (text && text !== cron) return { error: 'schedule and trigger give different times: send only one of them.' }
  return { schedule: text || cron, trigger: t }
}

const cardOf = (r: { name: string; prompt: string; schedule: string; timezone: string; trigger: RoutineTrigger | null }): RoutineCard => {
  const t = r.trigger
  return {
    name: r.name, prompt: r.prompt, timezone: r.timezone,
    when: { it: describeTrigger(t, r.schedule, 'it'), en: describeTrigger(t, r.schedule, 'en') },
    cron: !t ? r.schedule : t.type === 'schedule' ? [t.kind === 'cron' ? t.cron : '', t.secondCron ?? ''].filter(Boolean).join(' · ') : ''
  }
}

/** The routine after the call, with the same rule as the write: a new schedule replaces a schedule trigger. */
function afterCall(r: Routine, change: UpdateStateArgs = {}): RoutineCard {
  const text = (v: unknown, now: string): string => typeof v === 'string' && v ? v : now
  const schedule = text(change.schedule, '')
  return cardOf({
    name: text(change.name, r.title), prompt: text(change.prompt, r.prompt), schedule: schedule || r.schedule,
    timezone: text(change.timezone, r.timezone ?? ''), trigger: schedule && r.trigger?.type === 'schedule' ? null : r.trigger ?? null
  })
}

/**
 * Verdetto per update_state (puro). `routine` è la routine esistente per gli
 * id dell'argomento (null se assente/solo per create): chi chiede la card
 * deve passare la routine corrente letta dallo store.
 *
 * M3 (fase 0.3.1001): `create` con activate:true chiede UNA sola volta con
 * una card che mostra tutto (nome, quando, prompt) — approvata la routine
 * nasce GIÀ ATTIVA, negata NON nasce. Vale SOLO nei turni aperti da un
 * messaggio diretto dell'utente (`userDirectTurn`): altrove si crea in pausa
 * come sempre, e il risultato del tool lo dice al modello.
 */
export function updateStateVerdict(
  args: UpdateStateArgs,
  routine: Routine | null,
  opts: { userDirectTurn?: boolean } = {}
): StateVerdict {
  if (args.target !== 'routine') return { kind: 'allow' } // memory: come update_memory

  const action = String(args.action ?? '')
  if (action === 'create' && args.activate === true && opts.userDirectTurn) {
    const title = typeof args.name === 'string' && args.name.trim() ? args.name : '(senza nome)'
    const timing = createTiming(args)
    if ('error' in timing) return { kind: 'allow' } // the write refuses it and says why: nothing to approve
    const preview = typeof args.prompt === 'string' && args.prompt ? promptPreview(args.prompt) : ''
    const routine = cardOf({ name: title, prompt: typeof args.prompt === 'string' ? args.prompt : '', timezone: typeof args.timezone === 'string' ? args.timezone : '', ...timing })
    const tz = typeof args.timezone === 'string' && args.timezone ? ` (${args.timezone})` : ''
    return {
      kind: 'ask',
      reason: `create the routine "${title}" ACTIVE (it will run by itself): ${routine.when.en}${tz} — prompt: ${preview}`,
      ui: ui(UI.approvalUsCreateActive, { title, ...(preview ? { preview } : {}) }),
      routine
    }
  }
  if (action === 'resume' && routine) {
    // Only the stored routine: resume ignores other fields, so they must not reach the card.
    const preview = promptPreview(routine.prompt)
    return {
      kind: 'ask',
      reason: `activate the routine "${routine.title}" — ${describeTrigger(routine.trigger, routine.schedule, 'en')} — prompt: ${preview}`,
      ui: ui(UI.approvalUsResume, { title: routine.title, ...(preview ? { preview } : {}) }),
      routine: afterCall(routine)
    }
  }
  if (action === 'update' && routine?.enabled && (args.schedule !== undefined || args.prompt !== undefined)) {
    const next = afterCall(routine, args)
    const preview = typeof args.prompt === 'string' && args.prompt ? promptPreview(args.prompt) : ''
    return {
      kind: 'ask',
      reason: `change the execution of the active routine "${routine.title}" — ${next.when.en}${preview ? ` — prompt: ${preview}` : ''}`,
      ui: preview
        ? ui(UI.approvalUsUpdateWithPrompt, { title: routine.title, preview })
        : ui(UI.approvalUsUpdate, { title: routine.title }),
      routine: next
    }
  }
  // create/pause/delete sempre; resume/update senza routine esistente vanno
  // avanti e sarà l'esecuzione a dare l'errore leggibile ("non trovata")
  return { kind: 'allow' }
}

/**
 * Fase 5 (residuo M3): verdetto per una scrittura in memoria. Le memorie
 * CONDIVISE (scope 'user') entrano nel prompt di TUTTI i bot: scriverle,
 * aggiornarle o eliminarle chiede all'utente (la card mostra il contenuto) —
 * un'istruzione iniettata, es. letta in un'email, non può diventare una regola
 * permanente per ogni agente senza conferma. Lo scope 'agent' resta consentito.
 * `currentScope` è lo scope della memoria esistente per update/delete (serve
 * quando l'argomento non lo riporta); null se assente/sconosciuto.
 */
export function memoryScopeVerdict(
  args: UpdateStateArgs,
  currentScope: 'agent' | 'user' | null
): StateVerdict {
  const action = String(args.action ?? '')
  if (action !== 'write' && action !== 'update' && action !== 'delete') return { kind: 'allow' }
  const scope = args.scope === 'user' || args.scope === 'agent' ? args.scope : currentScope ?? 'agent'
  if (scope !== 'user') return { kind: 'allow' }
  const verb = action === 'write' ? 'create a' : action === 'update' ? 'update a' : 'delete a'
  const content = typeof args.content === 'string' && args.content.trim() ? ` — content: ${promptPreview(args.content)}` : ''
  const preview = typeof args.content === 'string' && args.content.trim() ? promptPreview(args.content) : ''
  return {
    kind: 'ask',
    reason: `${verb} memory shared by all bots (scope user)${content}`,
    ui: ui(UI.approvalMemoryScope, { action, withContent: preview ? 'yes' : 'no', ...(preview ? { preview } : {}) })
  }
}

/** Il UiText dell'entry event meta.automation per un'azione su routine (§3ter T2/T4, fase 17c). */
export function automationEventText(action: string, name: string, opts: { active?: boolean } = {}): UiText {
  switch (action) {
    case 'create':
      // M3 (fase 0.3.1001): la create approvata con activate nasce ATTIVA
      return opts.active === true ? ui(UI.eventRoutineCreateActive, { name }) : ui(UI.eventRoutineCreate, { name })
    case 'update': return ui(UI.eventRoutineUpdate, { name })
    case 'pause': return ui(UI.eventRoutinePause, { name })
    case 'resume': return ui(UI.eventRoutineResume, { name })
    case 'delete': return ui(UI.eventRoutineDelete, { name })
    default: return ui(UI.eventRoutineOther, { action, name })
  }
}

/**
 * B2 (fase beta.4): i NOMI dei campi di update_self nella lingua
 * dell'interfaccia, per la riga «Ha aggiornato il suo profilo: …». PURO.
 */
export function selfProfileFieldsText(fields: string[], lang: UiLanguage): string {
  const nameOf = (f: string): string => {
    switch (f) {
      case 'description': return formatUi(ui(UI.selfProfileFieldDescription), lang)
      case 'role': return formatUi(ui(UI.selfProfileFieldRole), lang)
      case 'name': return formatUi(ui(UI.selfProfileFieldName), lang)
      default: return f
    }
  }
  return [...new Set(fields)].map(nameOf).join(', ')
}
