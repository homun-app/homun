// Tipi condivisi — routines. Riesportati da src/shared/types.ts.

import type { ThinkingSetting } from './models'

export interface PollDraft {
  title: string
  prompt: string
  trigger: ConnectorPollTrigger
}

export interface RoutineInfo {
  id: number
  agent_id: string
  title: string
  prompt: string
  schedule: string
  enabled: number
  last_run: number | null
  lastSuccess?: number | null
  waitingForBot?: boolean
  /** Missed times are recovered from this instant on. Null for routines created before this rule. */
  catch_up_since?: number | null
  priceIssues?: number
  pollFailures?: number
  created_at: number
  /** fase 4: provenance 'agent' = creata dal bot via update_state (nasce in pausa); fase 7: 'template' = importata dal kickstart */
  provenance?: 'user' | 'agent' | 'template'
  description?: string
  timezone?: string
  /** fase 6: trigger esteso (null = schedule cron classica nella colonna schedule) */
  trigger?: RoutineTrigger | null
  /** fase 6: la routine è in pausa perché l'utente è via (riattivabile solo al rientro) */
  paused_for_away?: number
  /** fase 6: prossimo run calcolato dal daemon (ms epoch; null se non schedulabile) */
  next_run?: number | null
  /** fase 6: URL del webhook (solo trigger webhook, per copiarlo dalla UI) */
  webhook_url?: string
  /**
   * Fase 18b (H7): modello PROPRIo della routine (null = quello del bot).
   * Vale solo per il turno della routine; le continuazioni di task usano il bot.
   */
  providerId?: string | null
  model?: string | null
  thinking?: ThinkingSetting | null
}

/**
 * Fase 18b (H7): il modello proprio di una routine, come arriva alla RPC.
 * providerId null (o assente) = modello del bot; con providerId il modello è
 * obbligatorio (la RPC valida) e thinking è facoltativo.
 */
export interface RoutineModelPatch {
  providerId?: string | null
  model?: string | null
  thinking?: ThinkingSetting | null
}

// ---- trigger delle routine (fase 6, §3bis L3) ----

/** Schedule "ogni X alle HH:MM", precisa ('at') o circa ('around', ±15 min deterministici). */
export interface EveryScheduleSpec {
  every: 'day' | 'weekday' | 'week' | 'month' | 'hour'
  /** 'HH:MM'; per every:'hour' conta solo il minuto */
  at?: string
  /** 0-6 (domenica 0) — per every:'week' */
  weekday?: number
  /** 1-31 — per every:'month' */
  monthDay?: number
  mode: 'at' | 'around'
}

/** `recoverWhenBusy` absent: as the routine was born, on for new ones and off for the others. */
export type ScheduleTrigger = { recoverWhenBusy?: boolean; secondCron?: string } & (
  | { type: 'schedule'; kind: 'cron'; cron: string }
  | ({ type: 'schedule'; kind: 'every' } & EveryScheduleSpec))

/**
 * Poll di un tool MCP in sola lettura di un connettore connesso: estrae gli
 * id (idField = percorso semplice tipo "messages[].id") e produce un evento
 * per ogni id NUOVO. preset email/calendar_event = le due automazioni con UI
 * dedicata (il tool lo sceglie il preset da toolsOfServer, niente nomi cablati).
 */
export interface ConnectorPollTrigger {
  type: 'connector_poll'
  connectorId: string
  tool: string
  args?: Record<string, unknown>
  intervalMin: number
  idField: string
  /** Explicit opt-in. Absent for the original new-ID poll and all presets. */
  pauseOnErrors?: boolean
  onlyWhen?: { field: string; equals: string }
  stableField?: string
  /** Exact item ID and explicit scalar mapping for a confirmed return to stock. */
  restockWatch?: { sku: string; unavailable: string; available: string }
  priceWatch?: { field: string; country?: string; urgentOnly?: boolean }
  preset?: 'email' | 'calendar_event'
  /** solo preset calendar_event: il job parte N minuti prima dell'evento */
  offsetMinutes?: number
  /**
   * Fase 7 (residuo 0a): obbligatorio per i poll su server NON del catalogo
   * (aggiunti a mano): l'utente conferma in UI che il tool legge soltanto.
   * L'annotazione readOnlyHint di un server manuale non è verificata.
   */
  userConfirmedReadOnly?: boolean
}

/** Webhook: POST http://127.0.0.1:<porta daemon>/hooks/<routineId> con Bearer <token>. */
export interface WebhookTrigger {
  type: 'webhook'
  githubSigned?: true
  /** Protected by desktop storage. Only the daemon may populate this field. */
  githubSeal?: string
  onlyWhen?: ConnectorPollTrigger['onlyWhen']
  token: string
}

/** L'utente è tornato dopo un'assenza lunga (vedi presenza/look-around). */
export interface PresenceReturnTrigger {
  type: 'presence_return'
}

export interface FolderWatchTrigger {
  type: 'folder_watch'
  root: string
  addedAt: number
  intervalMin: number
  file?: string
  extension?: string
  /** Set by the daemon from the selected root, never trusted from the form. */
  identity?: string
}

/**
 * A routine as it will run once the card is approved: read from the store, never from what the call claims.
 * Words only, no trigger: the card stays in the chat, and a trigger can hold a secret.
 */
export interface RoutineCard { name: string; prompt: string; when: { it: string; en: string }; cron: string; timezone: string }

export type RoutineTrigger = FolderWatchTrigger | ScheduleTrigger | ConnectorPollTrigger | WebhookTrigger | PresenceReturnTrigger

/** L'evento che ha fatto scattare un job routine-run (entra nel prompt come <evento>). */
export interface TriggerEventPayload {
  source: 'folder_watch' | 'connector_poll' | 'webhook' | 'presence_return' | 'calendar_event'
  /**
   * Fase 17c correzioni (D1): il codice del tipo di evento, per il titolo
   * della bolla UI (open.triggerEvent). I job già in coda col payload vecchio
   * non ce l'hanno: l'apertura mostra il content com'è.
   */
  kind?: 'filesChanged' | 'newEmail' | 'newItem' | 'priceChange' | 'fieldChange' | 'calendarSoon' | 'webhook' | 'presenceReturn'
  /** Riga sintetica INGLESE per il modello ("New email: x", "Webhook received") */
  title: string
  /** Il titolo dell'elemento (o "id <id>"): dato esterno, resta com'è */
  item?: string
  /** Evidenza grezza (l'elemento nuovo, il corpo del webhook) */
  data?: unknown
  /** Several new elements found by the same check, instead of `data` */
  items?: unknown[]
  at?: number
}

export interface RoutineSuggestion {
  title: string
  schedule: string
  description: string
}
