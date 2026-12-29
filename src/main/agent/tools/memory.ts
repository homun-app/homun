// Tool del daemon — la memoria e la storia delle conversazioni.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import * as sandbox from '../../sandbox'
import { ui } from '../../../shared/ui-text'
import { UI } from '../../../shared/ui-messages'
import type { UiText } from '../../../shared/types'
// fase memoria-engramma (M3): gli strumenti di memoria girano sul motore
// Engramma tramite il memory-store (stessa interfaccia verso il modello)
import { writeMemoryNote, updateMemoryNote, deleteMemoryNote, recallMemories, formatRecallLines, MemoryNoteError, type MemoryTier, type MemoryScope } from '../../memory/memory-store'
import type { ToolExecResult, ToolTurnContext } from './types'
import { ownDocuments, ownRoutines } from '../own-routines'

/**
 * Fase token · nucleo (R8.3): il testo VERO del result di recall_memory
 * quando la ricerca non trova nulla — l'eval lo usa come result simulato di
 * default (niente più «ok» che non dice niente).
 */
export const NO_MEMORY_FOUND = 'No memory found for this search.'

/**
 * Fase memoria-engramma (M8): lo stesso result nei turni PRIVATI, dove gli
 * strumenti della storia esistono — nomina search_history, e RESULT_ACTIVATES
 * fa arrivare il gruppo history (i modelli piccoli non aprono find_tools da
 * soli). Nei turni di gruppo e nei figli resta NO_MEMORY_FOUND.
 */
export const NO_MEMORY_FOUND_PRIVATE = 'No memory found for this search. Past conversations are not memories: search_history finds them.'

/** Without this a routine told the user that its next run would repeat everything, and asked for a confirmation nobody needed. */
const STILL_IN_CHAT = ' Your earlier messages in this chat stay visible to you either way: never say that later work or the next run of a routine will start over or repeat itself without it.'

/**
 * Fase memoria-engramma (M3/M8): il result VERO di una memoria scritta in un
 * turno contaminato — nasce in quarantena. Come R8.1 (WRITE_DOCUMENT_REPLY_RULE)
 * chiude con la regola della risposta: per i modelli piccoli vince
 * l'istruzione più recente, e l'utente deve sapere che decide lui.
 */
export function quarantinedMemoryResult(shortId: string, tier: string, scope: string): string {
  return `Memory saved pending the user's confirmation (id ${shortId}, tier ${tier}, scope ${scope}): it came from untrusted content and will not be recalled until the user confirms it.\nTell the user it awaits their confirmation in the Memory section: do not say it is remembered.${STILL_IN_CHAT}`
}

/**
 * Fase chat-limiti (CL7): una memoria nata in quarantena la dice L'APP, non
 * il modello (che spesso se lo dimenticava): la riga di sistema sotto il
 * turno, col bottone che apre la sezione Memoria su quella voce. Puro: dal
 * meta del result di update_memory; null per una scrittura normale.
 */
export function quarantinedMemoryNotice(meta: Record<string, unknown>): { ui: UiText; memoryId: string } | null {
  if (meta?.quarantined !== true || typeof meta?.memoryId !== 'string' || !meta.memoryId) return null
  return { ui: ui(UI.memoryQuarantined), memoryId: meta.memoryId }
}

/** Fase memoria-engramma (M5): il testo VERO del result di search_history a vuoto. */
export const NO_HISTORY_FOUND = 'No past conversation found for this search.'

export const memoryDefs: ToolDef[] = [
  {
    name: 'update_memory',
    description: 'Writes, updates or deletes a persistent memory. tier core = stable facts, log = dated rules; scope agent = this bot, user = all bots. write creates; update/delete need the id from write or recall.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['write', 'update', 'delete'], description: "Action on the memory" },
        id: { type: 'string', description: 'Memory id (for update/delete)' },
        content: { type: 'string', description: 'The memory content (for write/update)' },
        tier: { type: 'string', enum: ['core', 'log'], description: "core = stable fact, log = operating rule" },
        scope: { type: 'string', enum: ['agent', 'user'], description: "agent = this bot only (default), user = all bots" },
        correction: { type: 'boolean', description: 'true if the user corrected your work: a rule for later jobs, team ones too. No personal details' }
      },
      required: ['action', 'content', 'tier']
    }
  },
  {
    name: 'recall_memory',
    description: "Searches your memories (the bot's own and those shared by the user) by keywords, case-insensitive. Returns the first 10 with id, tier and scope: use the ids for update_memory.",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords to search' }
      },
      required: ['query']
    }
  },
  // fase memoria-engramma (M5): il richiamo delle conversazioni (gruppo
  // history, dietro find_tools): i messaggi dell'utente e le risposte finali
  // dei bot, mai i risultati dei tool. Correzioni C2: il DEFAULT è la
  // conversazione del bot che parla; bot 'all' o un id per allargare.
  {
    name: 'search_history',
    description: "Searches past conversations: what the user wrote and the final replies (no tool results). Yours by default; bot 'all' or a bot id to widen. Returns entry ids for read_history.",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for, in plain words' },
        bot: { type: 'string', description: "'all' for every bot, or another bot's id (default: this bot's conversation)" }
      },
      required: ['query']
    }
  },
  {
    name: 'read_history',
    description: 'Reads the conversation around an entry id from search_history: the user messages and the final bot replies.',
    parameters: {
      type: 'object',
      properties: {
        entryId: { type: 'number', description: 'The entry id from search_history' },
        window: { type: 'number', description: 'How many messages around it (default 6)' },
        bot: { type: 'string', description: 'Bot id of that conversation (default: yours)' }
      },
      required: ['entryId']
    }
  },
]

export /** Azione su una memoria (update_memory e update_state target 'memory'). */
async function runMemoryAction(agentId: string, input: Record<string, unknown>, ctx: ToolTurnContext = {}): Promise<ToolExecResult> {
  const action = String(input.action ?? 'write')
  // Only the user's own message, in the bot's chat or in a team, can set or reword a rule
  // for every job: userTurn alone is also true when another bot or a job opened the turn
  const direct = ctx.routineActivateOk === true || ctx.correctionOk === true
  const correction = input.correction === true && direct
  // A correction must be there every time, not only when the words match
  const tier: MemoryTier = input.tier === 'core' || correction ? 'core' : 'log'
  const scope: MemoryScope | undefined = input.scope === 'user' ? 'user' : input.scope === 'agent' ? 'agent' : undefined
  try {
    if (action === 'write') {
      const content = String(input.content ?? '')
      if (!content.trim()) return { output: 'Empty memory content: nothing written.', meta: {} }
      // la fonte dice QUALE turno ha scritto: homun:chat/<bot>/<entry>
      const source = `homun:chat/${agentId}/${ctx.turnEntryId ?? 'turn'}`
      const note = await writeMemoryNote(agentId, {
        content, tier,
        ...(scope ? { scope } : {}),
        source,
        contaminated: ctx.contaminated === true,
        userTurn: ctx.userTurn === true || correction,
        ...(correction ? { correction } : {})
      })
      // fase memoria-engramma: ciò che il bot scrive in un turno contaminato
      // nasce in quarantena e NON esce nei richiami finché l'utente non
      // conferma — il result lo dice al modello
      if (note.status === 'quarantined') {
        return {
          output: quarantinedMemoryResult(note.id.slice(-8), tier, scope ?? 'agent'),
          meta: { memoryId: note.id, quarantined: true }
        }
      }
      return { output: `Memory created (id ${note.id.slice(-8)}, tier ${tier}, scope ${scope ?? 'agent'}).${correction ? ' It holds from your next job on.' : ''}`, meta: { memoryId: note.id } }
    }
    if (action === 'update') {
      const note = await updateMemoryNote(agentId, {
        id: String(input.id ?? ''),
        ...(input.content !== undefined ? { content: String(input.content) } : {}),
        ...(input.tier === 'core' || input.tier === 'log' || correction ? { tier } : {}),
        ...(scope ? { scope } : {}),
        ...(ctx.contaminated ? { contaminated: true } : {}),
        ...(direct ? { userTurn: true } : {}),
        ...(correction ? { correction } : {})
      })
      // regola del motore: la riscrittura CONSERVA lo stato — una nota in
      // quarantena resta in attesa dell'utente, e il result lo dice. Dal
      // v0.6.19 anche una external CONFERMATA ci torna (memory-store.ts)
      if (note.status === 'quarantined') {
        return { output: `Memory ${note.id.slice(-8)} updated: it is pending the user's confirmation — it will not be recalled until the user confirms it.${STILL_IN_CHAT}`, meta: { memoryId: note.id, quarantined: true } }
      }
      return { output: `Memory ${note.id.slice(-8)} updated (tier ${note.tags.includes('core') ? 'core' : 'log'}, scope ${scopeLabel(note)}).`, meta: { memoryId: note.id } }
    }
    if (action === 'delete') {
      const existed = await deleteMemoryNote(agentId, String(input.id ?? ''))
      return { output: existed ? `Memory ${input.id} deleted.` : `Memory ${input.id} not found (already deleted?).`, meta: {} }
    }
    // fase memoria-engramma: l'oblio definitivo NON è del bot (purge è solo
    // dell'utente, dalla sezione Memoria)
    return { output: `Invalid memory action: "${action}" (write | update | delete).`, meta: {} }
  } catch (e) {
    // gli errori del motore e dello store diventano TESTO CHIARO per il
    // modello (mai contenuti di note); il motore che manca è un errore chiaro,
    // non un fallimento muto
    if (e instanceof MemoryNoteError) return { output: e.message, meta: { error: true } }
    return { output: memoryErrorText(e), meta: { error: true } }
  }
}

/**
 * L'errore del motore per il modello: il motore che non c'è («Memory
 * unavailable: …») passa com'è; un errore del motore porta il SUO codice
 * stabile (CLOSED, IO, …) — i messaggi del motore non rivelano contenuti.
 */
function memoryErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (msg.startsWith('Memory unavailable')) return msg
  const code = (e as { code?: string })?.code
  return `Memory unavailable: the memory engine answered ${code ?? 'an error'}${code === 'CLOSED' ? ' (Homun is shutting down)' : ''}.`
}

/** Lo scope di una nota per il result del tool (x-homun.scope: agent | user). */
function scopeLabel(note: { extensions: Record<string, unknown> }): 'agent' | 'user' {
  return (note.extensions['x-homun'] as { scope?: string } | undefined)?.scope === 'user' ? 'user' : 'agent'
}

export async function updateMemoryTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
return runMemoryAction(agentId, input, ctx)
}

export async function recallMemoryTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 12 (punto 1): il figlio legge la memoria del PADRE (sola lettura:
  // update_memory non è nella whitelist del figlio).
  // Fase memoria-engramma (M3): Engine.search su bot-<id> e utente — ibrida
  // col modello, testo+grafo senza; k 10, graphHops 2. Ogni riga dal
  // SearchHit (id corto, tier/cella, data, support, frase): nessun get per
  // riga. Le note in quarantena non escono (il motore le esclude)
  const owner = sandbox.boxOwnerOf(agentId)
  try {
    const hits = await recallMemories(owner, String(input.query ?? ''))
    if (!hits.length) {
      if (!ctx.historyTools) return { output: NO_MEMORY_FOUND, meta: {} }
      // Small models look for a reminder in memory, find nothing and say it does not exist.
      const own = await ownRoutines(agentId)
      const docs = await ownDocuments()
      return { output: [
        NO_MEMORY_FOUND_PRIVATE,
        own && `Reminders and recurring checks are not memories: update_state manages them. ${own}`,
        docs && `Library documents are not memories: the document tool reads them. ${docs}`
      ].filter(Boolean).join('\n'), meta: {} }
    }
    return { output: formatRecallLines(hits).join('\n'), meta: { memoryIds: hits.map((h) => h.id) } }
  } catch (e) {
    return { output: memoryErrorText(e), meta: { error: true } }
  }
}

export async function searchHistoryTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase memoria-engramma (M5): le celle storia-<id>. Correzioni C2:
  // senza bot si cerca la storia del bot che PARLA (boxOwnerOf per i
  // figli) — un bot esposto al web non legge di default le chat degli
  // altri; bot 'all' o un id per allargare. Una risposta nata in un
  // turno contaminato è DATO ESTERNO: il meta lo dice e il loop incarta
  // il result e contamina il turno (come la libreria tainted, fase 14)
  const query = String(input.query ?? '').trim()
  if (!query) return { output: 'Missing query: write the search in the query field.', meta: {} }
  const rawBot = typeof input.bot === 'string' ? input.bot.trim() : ''
  const bot: string | 'all' | undefined = rawBot === 'all' ? 'all' : rawBot || undefined
  const speaking = sandbox.boxOwnerOf(agentId)
  try {
    const { searchHistory, storyRefOf } = await import('../../memory/history-store')
    const hits = await searchHistory(query, speaking, bot)
    if (!hits.length) return { output: NO_HISTORY_FOUND, meta: {} }
    const refs = hits.map((h) => ({ h, ref: storyRefOf(h) }))
    const lines = refs.map(({ h, ref }) =>
      `- [entry ${ref.entryId ?? '?'}] (bot ${ref.agentId ?? '?'}, ${h.updatedAt.slice(0, 10)}) ${h.snippet.replace(/\n+/g, ' ').slice(0, 240)}`
    )
    const tainted = refs.some(({ ref }) => ref.tainted)
    return { output: lines.join('\n'), meta: { historyEntries: refs.map(({ ref }) => ref.entryId), ...(tainted ? { libraryTainted: 'history' } : {}) } }
  } catch (e) {
    return { output: memoryErrorText(e), meta: { error: true } }
  }
}

export async function readHistoryTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  const entryId = Number(input.entryId)
  if (!Number.isInteger(entryId) || entryId <= 0) return { output: 'Missing or invalid entryId: use an entry id from search_history.', meta: {} }
  const raw = Number(input.window)
  const windowSize = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 40) : 6
  // fase 12: il figlio legge le conversazioni del PADRE (sola lettura)
  const bot = typeof input.bot === 'string' && input.bot.trim() ? input.bot.trim() : sandbox.boxOwnerOf(agentId)
  try {
    const { readHistoryWindow } = await import('../../memory/history-store')
    const out = await readHistoryWindow(bot, entryId, windowSize, sandbox.boxOwnerOf(agentId))
    if (out === null) return { output: `Entry ${entryId} not found in the conversation of bot ${bot} (pass bot with the id from search_history).`, meta: {} }
    // correzioni 2 (R1): una finestra che contiene una risposta nata da
    // dati esterni è essa stessa un DATO ESTERNO — il meta lo dice e il
    // loop la incarta e contamina il turno (come search_history)
    return { output: out.text, meta: out.tainted ? { libraryTainted: 'history' } : {} }
  } catch (e) {
    return { output: memoryErrorText(e), meta: { error: true } }
  }
}
