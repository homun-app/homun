import { FIRST_RUN_RULE } from '../turn-sends'
import { currentMission } from '../../store/mission-context'
// Le funzioni e le costanti di supporto del turno (testi dei solleciti, chiavi
// pure, helper dei risultati): erano in loop.ts e servono a più fasi. Stanno
// qui perché le fasi non dipendano da loop.ts (niente cicli tra i moduli).
import * as permissions from '../permissions'
import { db, getSetting, getAgent, createAgent, updateAgent, getEntries } from '../../store/db'
import { DEFAULT_SUBAGENT_DEADLINE_MIN, openSubagentsOf, listSubagentsOf, newSubagentId, insertSubagent, getSubagent, updateSubagent, closeSubagent } from '../../store/subagents'
import { subagentBriefError, MAX_SPAWNS_PER_TURN, MAX_OPEN_SUBAGENTS, type SubagentCheckSnapshot, subagentInProgress, waitForSubagentChange, noNewsWaitCount, CHECK_SUBAGENT_NOTHING_NEW_LINE, CHECK_SUBAGENT_CLOSE_TURN_LINE } from '../subagents'
import { activityOf } from '../loop-guard'
import { onSubagentTerminal } from '../../../daemon/subagent-ops'
import { analyzeCommand } from '../shell-ast'
import { isNeverAuto, commandKey } from '../permission-rules'
import { proxyReadTurnKey, COMPOSIO_PROXY_EXECUTE_TOOL, toolBatchOf, batchActions, composioActionKey } from '../../connectors/tool-batch'
import { type TurnRetry, type UiText } from '../../../shared/types'
import { formatUi, ui } from '../../../shared/ui-text'
import { formatSubagentParentMessage } from '../../../shared/agent-message'
import { deliverToRunningTurn, loopUiLanguage, running } from './shared'
import type { EmptyReplyWhy, RunTurnOptions, SubagentToolDeps, SubagentToolResult } from '../loop'

/**
 * Fase 17b correzioni (B4): i result fissi di ask_user e wake_parent, esportati
 * perché l'eval li RIUSA — la storia dell'eval deve contenere i testi che il
 * codice produce, non copie a mano.
 */
export const ASK_USER_RESULT =
  'widget shown to the user: the turn ends and the answer will arrive as a new user message. Do not repeat the question.'

/**
 * B2 (fase b20-bug): il sollecito dell'UNICO tentativo quando un turno che
 * NON è della chat diretta dell'utente (un risveglio di sistema, il messaggio
 * di un altro bot) finisce con una risposta vuota. Prima il recupero di R5
 * esisteva solo nei turni dell'utente: un risveglio col modello muto faceva
 * UNA chiamata e finiva con l'avviso. Come R5: SENZA strumenti, il testo della
 * risposta è la risposta — un turno automatico non ne apre un altro.
 */
export const EMPTY_REPLY_NUDGE = 'Your reply was empty: write your answer now, as plain text.'

/**
 * I passi di un turno. SV7 (fase schermo-vivo): da 24 a 100 — un lavoro sullo
 * schermo costa ~3 passi per oggetto (guardare, cliccare, catturare) e 24
 * fermavano il turno a metà, IN SILENZIO. Restano le protezioni della serie
 * (loop-guard) per chi gira a vuoto: il tetto è solo il fusibile. L'eval
 * (behaviors.eval.ts) lo IMPORTA (correzione J4): il figlio eval ha lo stesso
 * budget del loop vero — con 100 l'eval consuma più passi per scenario, ma
 * non si esegue in questa fase (scritto nel REPORT).
 */
export const MAX_STEPS = 100

/** How many times one turn may ask for the rest of a reply that was cut short. */
export const MAX_CONTINUATIONS = 3

/**
 * Fase risposta (R5): il result delle chiamate di strumento che un modello
 * inventa comunque nella chiamata di recupero (che va al modello SENZA tool).
 */
export const RECOVERY_NO_TOOLS_RESULT =
  'Not executed: this recovery call has no tools. Write your answer to the user as plain text.'

/**
 * Fase 3 → fase risposta (R5): il sollecito dell'UNICA chiamata di recupero
 * quando un turno in chat privata finisce con una risposta vuota. SENZA
 * strumenti: il testo della risposta È la risposta.
 */
export const RECOVERY_NUDGE =
  'Your reply was empty: write your answer to the user now, as plain text.'

/**
 * An empty reply right after a tool result is usually a pause, not the end.
 * The tools stay available: without them the model could only promise the next
 * step, and the turn would close as completed with the work undone.
 */
export const CONTINUE_NUDGE =
  'Your reply was empty. If the request is not finished, continue it now with a tool call. If it is finished, write the answer as plain text.'
export const MAX_CONTINUE_NUDGES = 3
export const UNREAD_DOCUMENT_NUDGE =
  'The document you tried to open was not found, so you have not read any document in this turn. ' +
  'If one of the listed items is the right one, open it now with read_document and its id, then answer from its text. ' +
  'Otherwise tell the user that you did not find it. Never state contents you have not read.'
export const FIRST_SILENCE_NUDGE =
  'This is the first report of this routine: the user has received nothing from it yet, and what was said while preparing it does not count. ' +
  'Look again at what you just read. If any of it is covered by the request, write the report now. If there is really nothing, answer NO_RESPONSE again.'
export const FIRST_SILENCE_AFTER_SETUP_NUDGE =
  'This is the first run of this routine, after the message you wrote while preparing it. ' + FIRST_RUN_RULE +
  ' If nothing is left to tell, answer NO_RESPONSE again.'
export const CHANGE_FAILED_NUDGE =
  'Your last change to the routine failed, so nothing changed. If you can correct the call, make it now. ' +
  'Otherwise tell the user plainly that it was not done and what you need. Never say that it was done.'
export const ANNOUNCED_NUDGE =
  'This reply closes the run. If it announces something you have not done yet, do it now and give the complete result. ' +
  'If it is already the complete result, send it again unchanged.'
export const SOURCE_NUDGE =
  'This run has not read its source yet. What earlier runs read is out of date. Read it again now with a tool, then answer from what you find.'

/**
 * Fase 19a (V5): il result fisso di request_takeover — il turno FINISCE
 * (come ask_user); quando l'utente preme «Ho finito» arriva un nuovo messaggio
 * col testo costante TAKEOVER_DONE_TEXT (exportato per l'eval, come questi).
 */
export const REQUEST_TAKEOVER_RESULT =
  'the user has been asked to take over your screen: your turn ends here. When they are done you receive a message and can continue. Never ask the user to paste passwords or codes in chat.'

/** SV7: quando mancano questi passi alla fine, il result riceve l'avviso. */
export const STEPS_WARNING_LEFT = 5

export const WAKE_PARENT_RESULT = 'Delivered to the parent. You are done: do nothing else.'

/**
 * AH5 (fase aiutanti): run-command nel box con uscita di rete NONE (i fatti
 * veri: modalità sandbox + motore attivo + rete). Import dinamico: il mock
 * dei test di '../../sandbox' resta quello di sempre.
 */
export async function boxRunCommandIsolated(): Promise<boolean> {
  try {
    const { sandboxMode, boxShellEgressOf } = await import('../../sandbox')
    return sandboxMode() === 'box' && boxShellEgressOf() === 'none'
  } catch {
    return false
  }
}

/**
 * Fase app (A6/A7): il nome umano di uno strumento Composio per la card
 * («Gmail · Invia email»); null se non è uno strumento Composio o il daemon
 * non lo conosce (il fallback dello slug leggibile lo fa la UI). R4
 * (ritocchi): porta anche slug e versione (nome nella lingua della UI,
 * Dettagli tecnici della card).
 */
export async function describeComposio(toolName: string): Promise<{ app: string; action: string; slug: string; version?: string; original?: string } | null> {
  if (!toolName.startsWith('composio__')) return null
  const { describeComposioTool } = await import('../../connectors/composio')
  return describeComposioTool(toolName)
}

/**
 * B2 (puro): il motivo di una risposta vuota. Si conosce in due casi — il
 * modello ha ragionato senza scrivere la risposta, oppure non ha emesso
 * nessun token in uscita; negli altri l'avviso non inventa un motivo.
 */
export function emptyReplyWhy(call: { reasoning?: string; outputTokens?: number | null }): EmptyReplyWhy {
  if (call.reasoning?.trim()) return 'reasoning'
  if (call.outputTokens === 0) return 'noOutput'
  return ''
}

// ---- fase velocità: traccia (S1) e sessione stabile (S4) ----

/** Il contatore dei turnId della traccia (S1): t-1, t-2, … per vita del daemon. */

/** fase cartelle-mac (CM5): l'esito di cerca_file/leggi_file che apre la card di permesso (senza cartelle, o il percorso fuori da tutte). */
export function isFolderAskMeta(meta: Record<string, unknown>): boolean {
  return meta.noFolders === true || meta.outsideFolders === true
}

/**
 * R3 (fase app — ritocchi): i dati umani della card per i tool MCP — il nome
 * del server e l'annotazione distruttiva — così la frase del motivo può dire
 * «su Ufficio» e il nome tecnico mcp__server__tool resta nei Dettagli
 * tecnici chiusi. Vuoto per gli strumenti non MCP.
 */
export async function mcpAppMetaOf(toolName: string): Promise<Record<string, unknown>> {
  if (!toolName.startsWith('mcp__')) return {}
  const serverId = toolName.split('__')[1] ?? ''
  let name = serverId
  try {
    const { listServers } = await import('../../mcp')
    const { serverOfToolName } = await import('../../mcp/slug')
    name = serverOfToolName(listServers(), toolName)?.name ?? serverId
  } catch { /* elenco non disponibile: resta l'id del server */ }
  return { mcpApp: name, ...(permissions.mcpAnnotationsOf(toolName)?.destructiveHint ? { mcpDestructive: true } : {}) }
}

/**
 * AH4 (fase aiutanti): la chiave della chiamata per il registro dei rifiuti —
 * stesso tool e STESSI argomenti (le chiavi degli oggetti si ordinano, così
 * {a,b} e {b,a} sono la stessa chiamata). PURA.
 */
export function refusedCallKey(tool: string, args: Record<string, unknown>): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sorted)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, x]) => [k, sorted(x)])
          )
        : v
  return `${tool}\n${JSON.stringify(sorted(args))}`
}

/**
 * Fase 17c (C2): i valori del motivo dell'ask del browser per l'id
 * card.browserAsk (select su reasonKind): il codice del motivo e le parti
 * variabili (ref, campo, nome, ruolo dell'elemento).
 */
export function riskAskValues(ask: import('../browser-guard').BrowserAskInfo): Record<string, string> {
  const vals: Record<string, string> = { reasonKind: ask.kind }
  if (ask.ref !== undefined) vals.ref = ask.ref
  if (ask.field !== undefined) vals.field = ask.field
  if (ask.name !== undefined) vals.name = ask.name
  if (ask.role !== undefined) vals.role = ask.role
  return vals
}

/**
 * Fase 12 (punto 2): i tool del PADRE — spawn_subagent, check_subagent,
 * message_subagent, stop_subagent. Il figlio è una riga agents nascosta con
 * parent_id + una riga subagents; il job subagent-run è sulla SUA corsia (il
 * parallelismo arriva gratis: tre figli sono tre agenti).
 */
export async function runSubagentTool(
  agentId: string,
  call: { name: string },
  input: Record<string, unknown>,
  deps: SubagentToolDeps
): Promise<SubagentToolResult> {
  const database = db()
  if (deps.inSubagent) {
    return { output: 'not available to subagents: no subagents inside subagents' }
  }
  const deadlineMin = getSetting<number>('subagents.deadlineMin', DEFAULT_SUBAGENT_DEADLINE_MIN)
  // Words written after reading outside content carry that mark into the job: they are not the person's own.
  const origin = { ...(deps.contaminated ? { contaminated: true } : {}), ...(deps.untrustedTurn ? { untrusted: true } : {}) }

  if (call.name === 'spawn_subagent') {
    if (deps.inGroupTurn) {
      return { output: 'In group turns subagents are not launched: there you coordinate with the group (post_to_group).' }
    }
    const title = String(input.title ?? '').trim()
    const brief = String(input.brief ?? '').trim()
    if (!title || !brief) return { output: 'Subagent not launched: title and brief are required.' }
    const briefError = subagentBriefError(brief)
    if (briefError) return { output: `Subagent not launched: ${briefError}.` }
    if (deps.spawnsInTurn > MAX_SPAWNS_PER_TURN) {
      return { output: `Turn limit reached: at most ${MAX_SPAWNS_PER_TURN} spawn_subagent per turn.` }
    }
    if (openSubagentsOf(database, agentId) >= MAX_OPEN_SUBAGENTS) {
      return { output: `There are already ${MAX_OPEN_SUBAGENTS} open subagents (queued or working): stop some with stop_subagent or wait for the batch results.` }
    }
    const parent = getAgent(agentId)
    const batchId = deps.batchIdOf()
    const now = Date.now()
    const childId = newSubagentId()
    // il figlio: riga agents NASCOSTA (parent_id), nome "<padre> · <title>",
    // modello e provider COPIATI dal padre
    // fase 16c correzioni (R3.3): NON passa da resolveAgentModel e va bene così
    // — è una COPIA dei CAMPI del padre (providerId e model, anche null/null),
    // non una risoluzione: un padre «Come gli altri» genera un figlio
    // null/null che a sua volta segue il principale quando il suo turno gira
    // (runTurn → resolveAgentModel, l'unico punto che decide)
    createAgent(`${parent?.name ?? agentId} · ${title}`, title, { parentId: agentId, id: childId })
    updateAgent(childId, { providerId: parent?.providerId ?? null, model: parent?.model ?? null })
    insertSubagent(database, {
      id: childId, parentId: agentId, parentTaskId: deps.parentTaskId ?? null, parentEntryId: deps.parentEntryId, batchId, title, brief,
      deadlineAt: now + deadlineMin * 60_000, createdAt: now,
      untrusted: deps.untrustedTurn, automatic: deps.automatic
    })
    // on the row too: it holds through a restart, a deadline or a stop, and goes back to the chat with the result
    if (deps.contaminated) updateSubagent(database, childId, origin)
    const { enqueueJob } = await import('../../store/jobs')
    enqueueJob(database, {
      agentId: childId, kind: 'subagent-run',
      payload: {
        subagentId: childId, first: true, ...origin,
        ...(deps.squadId !== undefined ? { squadId: deps.squadId } : {}),
        // Q7: il brief del figlio porta la lingua della conversazione
        ...(deps.language ? { language: deps.language } : {})
      },
      runAt: now, now
    })
    return {
      // R8.2: il result riuscito chiude col richiamo a spawnare SUBITO gli
      // altri pezzi indipendenti, nello stesso turno
      output: `Subagent "${title}" launched (id ${childId}): it works in parallel; the batch results all arrive together when the last one finishes. Do not wait for it in a loop.\n${deps.atOnce ? HANDED_OVER_RULE : SPAWN_SIBLINGS_RULE}`,
      card: { type: 'subagent', subagentId: childId, title },
      changed: true
    }
  }

  const id = String(input.id ?? '')
  const root = currentMission() ?? null
  const row = getSubagent(database, id, root)
  // solo figli PROPRI: il registro lo dice, non serve listAgents
  if (!row || row.parent_id !== agentId) {
    const open = listSubagentsOf(database, agentId).filter((r) => subagentInProgress(r.status) && getSubagent(database, r.id, root))
    const known = open.length ? ` Still open: ${open.map((r) => `"${r.title}" (id ${r.id})`).join(', ')}.` : ''
    return { output: `Subagent not found ("${id}"): the ids are the sub_… returned by spawn_subagent, and only YOUR own children.${known}` }
  }

  if (call.name === 'check_subagent') {
    // T1 (fase web-strategia): su un figlio IN CORSO questa non è più una
    // fotografia istantanea ma un'attesa VERA (long-poll): ritorna appena il
    // figlio cambia qualcosa (passo nuovo, stato, risultato) o dopo al
    // massimo 60 s con «ancora in corso, nessuna novità». Due attese di fila
    // senza novità → il result dice di CHIUDERE il turno: il figlio sveglia
    // da solo con wake_parent.
    const snapshot = (): SubagentCheckSnapshot => {
      const r = getSubagent(database, row.id, root) ?? row
      return {
        status: r.status,
        steps: getEntries(r.id).filter((e) => e.kind === 'tool-call').length,
        summary: r.summary ?? null
      }
    }
    const render = (): string => {
      const fresh = getSubagent(database, row.id, root) ?? row
      const entries = getEntries(fresh.id)
      const steps = entries.filter((e) => e.kind === 'tool-call').length
      const lastCall = [...entries].reverse().find((e) => e.kind === 'tool-call' && e.meta?.name)
      let activity = 'no activity yet'
      if (lastCall) {
        try {
          const args = JSON.parse(String(lastCall.meta?.arguments ?? '{}')) as Record<string, unknown>
          activity = `${String(lastCall.meta?.name)} ${activityOf(String(lastCall.meta?.name), args).target}`.trim()
        } catch {
          activity = String(lastCall.meta?.name ?? '')
        }
        // After outside content the target is a word of the page, not of the job: the name of the tool is enough.
        if (fresh.contaminated || fresh.untrusted) activity = String(lastCall.meta?.name)
      }
      const now = Date.now()
      const elapsed = Math.max(0, Math.round((now - fresh.created_at) / 60_000))
      const left = Math.max(0, Math.round((fresh.deadline_at - now) / 60_000))
      const childStatus = getAgent(fresh.id)?.status
      const waiting = childStatus === 'paused-for-approval' ? ' — waiting for the user\'s confirmation on one of the child\'s cards' : ''
      const lines = [
        `Subagent "${fresh.title}" (id ${fresh.id}): status ${fresh.status}${waiting}.`,
        `Time: ${elapsed} min elapsed, deadline in ${left} min. Steps: ${steps}. Last activity: ${activity}.`
      ]
      if (!subagentInProgress(fresh.status)) {
        lines.push(`Summary: ${fresh.summary ?? '(none)'}`)
        if (fresh.report_path) lines.push(`Report: ${fresh.report_path}`)
      }
      return lines.join('\n')
    }
    // A result carries the marks of the job that made it, as when it arrives by itself.
    const marks = (): Pick<SubagentToolResult, 'contaminated' | 'untrusted'> => {
      const fresh = getSubagent(database, row.id, root) ?? row
      if (subagentInProgress(fresh.status)) return {}
      return { ...(fresh.contaminated ? { contaminated: true } : {}), ...(fresh.untrusted ? { untrusted: true } : {}) }
    }
    if (!subagentInProgress(row.status)) {
      // terminale: la risposta di oggi, immediata
      subagentEmptyWaits.delete(`${agentId}:${row.id}`)
      return { output: render(), ...marks() }
    }
    if (deps.atOnce) return { output: `${render()}\nIt goes on by itself: answer the user now with what is above.`, meta: { subagentNews: true } }
    const wait = await waitForSubagentChange({
      snapshot,
      sleep: subagentWaitSleep,
      now: () => Date.now(),
      ...(checkSubagentWaitOpts ? { maxMs: checkSubagentWaitOpts.maxMs, pollMs: checkSubagentWaitOpts.pollMs } : {})
    })
    let output = render()
    const key = `${agentId}:${row.id}`
    if (wait.changed) {
      // la novità azzera le attese a vuoto
      subagentEmptyWaits.delete(key)
      return { output, meta: { subagentNews: true }, ...marks() }
    }
    const empty = noNewsWaitCount(subagentEmptyWaits.get(key) ?? 0, wait)
    subagentEmptyWaits.set(key, empty)
    output += `\n${CHECK_SUBAGENT_NOTHING_NEW_LINE}`
    if (empty >= 2) output += `\n${CHECK_SUBAGENT_CLOSE_TURN_LINE}`
    return { output, meta: { subagentNews: false } }
  }

  if (call.name === 'message_subagent') {
    const text = String(input.text ?? '').trim()
    if (!text) return { output: 'Missing text: write the message in the text field.' }
    if (row.status === 'stopped' || row.status === 'stopped-loop' || row.status === 'expired') {
      return { output: `"${row.title}" is ${row.status}: it does not reopen with a message (a new spawn_subagent is needed).` }
    }
    const now = Date.now()
    // done/failed → RIAPRE sul LOTTO DEL TURNO CORRENTE (lo stesso delle
    // spawn, correzione J2): due figli riaperti nello stesso turno del padre
    // formano UN lotto e danno UN solo risveglio; il sigillo lo mette la fine
    // del turno. Nuova scadenza e woken azzero come prima
    const reopened = row.status === 'done' || row.status === 'failed'
    if (reopened) {
      updateSubagent(database, row.id, {
        status: 'queued', batch_id: deps.batchIdOf(), parent_entry_id: deps.parentEntryId, woken: false, sealed: false,
        deadline_at: now + deadlineMin * 60_000
      })
    }
    if (deps.contaminated || deps.untrustedTurn) updateSubagent(database, row.id, origin)
    const { enqueueJob } = await import('../../store/jobs')
    const job = enqueueJob(database, {
      agentId: row.id, kind: 'subagent-run',
      payload: { subagentId: row.id, message: text, ...origin },
      runAt: now, now
    })
    // At work it reads it at its next step, like a message of yours. The queued copy is used up there,
    // and starts a turn of its own only if this one ends first.
    if (!reopened && job && deliverToRunningTurn(row.id, {
      jobId: job.id, text: formatSubagentParentMessage(getAgent(agentId)?.name ?? agentId, text), ...origin
    }, database)) {
      return { output: `"${row.title}" (id ${row.id}) is at work and reads this message at its next step, without starting over. Tell the user in one sentence what changes.`, changed: true }
    }
    return {
      output: reopened
        ? `Subagent "${row.title}" (id ${row.id}) REOPENED on this message: it works and the result arrives when this turn's batch has closed.`
        : `Message queued for "${row.title}" (id ${row.id}): it will receive it in its turn.`,
      changed: true
    }
  }

  // stop_subagent: interrompe il turno, cancella i job in coda, chiude
  if (call.name === 'stop_subagent') {
    interrupt(row.id)
    const { cancelAgentJobs } = await import('../../store/jobs')
    cancelAgentJobs(database, row.id)
    const closed = closeSubagent(database, row.id, { status: 'stopped', finishedAt: Date.now() })
    if (closed) onSubagentTerminal(database, row.id, deps.emit)
    return {
      output: `Subagent "${row.title}" stopped: turn interrupted and queued jobs cancelled. The batch result still arrives when the other children finish.`,
      changed: true
    }
  }

  return { output: `Unknown tool: ${call.name}` }
}

/** SV7: l'avviso in coda al result del modello (inglese, una volta per turno). */
export const stepsLeftWarning = (left: number): string =>
  `[${left} steps left in this turn: wrap up now — show the user what you have (show_images for pictures) and answer.]`

/** SV7: l'avviso per il FIGLIO (chiama wake_parent con quello che ha). */
export const stepsLeftWarningChild = (left: number): string =>
  `[${left} steps left in this turn: wrap up now — call wake_parent with what you have.]`

/** From here on a job writes down what it has: past its time it is stopped, and what is only in its head is lost. */
export const JOB_WRAP_UP_MS = 7 * 60_000
export const timeLeftWarningChild = (ms: number): string =>
  `[About ${Math.max(1, Math.floor(ms / 60_000))} minutes left for this job: stop searching. Write what you have in the document now, say what is still to be checked, then call wake_parent.]`

/**
 * Fase 8 (punto 2): chiave della grant "Consenti per questo turno" — lo stesso
 * tool con la stessa chiave del gate fino a fine turno. Per run-command la
 * chiave è l'insieme delle chiavi dei comandi della riga. null = azione non
 * turn-grantabile (update_state come "Consenti sempre", comandi never-auto):
 * il click ricade su "Consenti una volta".
 */
export async function turnGrantKey(tool: string, input: Record<string, unknown>): Promise<string | null> {
  if (tool === 'update_state') return null
  // fase 14 (7d): il grant "per questo turno" del fill vale per QUEL login su
  // QUELL'origine (l'origine la mette il loop nell'input dell'approval)
  if (tool === 'fill_credential') {
    return `fill_credential|${String(input.id ?? '')}|${String(input.origin ?? '')}`
  }
  if (tool === 'run-command') {
    const analysis = await analyzeCommand(String(input.command ?? ''))
    if (!analysis.commands.length || analysis.commands.some((c) => isNeverAuto(c))) return null
    return [...new Set(analysis.commands.map(commandKey))].sort().join(';')
  }
  // fase cartelle-mac (CM6): comando_mac — la chiave di turno vale solo per
  // una riga di SOLA LETTURA (le sue chiavi, con il suo spazio: una concessione
  // di turno di run-command non copre il Mac); il livello 2 non si concede per
  // il turno (fase comandi-mac: la sua card porta neverAuto, la voce resta spenta)
  if (tool === 'comando_mac') {
    const { macCommandClass } = await import('../mac-command')
    const cls = macCommandClass(await analyzeCommand(String(input.command ?? '')))
    return cls.readOnly ? `mac:${[...new Set(cls.keys)].sort().join(';')}` : null
  }
  // fase Composio OAuth (C7): il grant di turno di un blocco vale per le SUE
  // azioni (chiavi composio-action:…), come «Consenti sempre»; un blocco
  // incompleto non è turn-grantabile (non si vede cosa concederebbe)
  if (tool.startsWith('mcp__')) {
    // RW (fase revisore sulla richiesta): le LETTURE grezze del PROXY
    // (GET/HEAD) hanno la chiave loro, composio-proxy:<toolkit>:read — copre
    // le altre letture grezze dello stesso toolkit fino a fine turno; le
    // scritture grezze non sono turn-grantabili (chiedono ogni volta)
    const proxyRead = proxyReadTurnKey(tool, input)
    if (proxyRead) return proxyRead
    if (tool.split('__').slice(2).join('__') === COMPOSIO_PROXY_EXECUTE_TOOL) return null
    const shape = toolBatchOf(tool.split('__').slice(2).join('__'))
    if (shape) {
      const actions = batchActions(shape, input).actions
      if (!actions.length) return null
      return [...new Set(actions.map(composioActionKey))].sort().join(';')
    }
  }
  return `${tool}|${permissions.targetKey(tool, input)}`
}

/**
 * B2 (puro): ciò che serve a «Riprova» per ripetere ESATTAMENTE questo turno
 * — lo stesso testo e la stessa origine (chi l'ha aperto, le sue bandiere).
 * Null dove un nuovo turno non ha senso: i turni di gruppo e dei figli hanno
 * il loro protocollo (pass, wake_parent) e non si rilanciano da qui.
 */
export function turnRetryPayload(opts: RunTurnOptions, userText: string, images?: string[]): TurnRetry | null {
  if (opts.groupTurn !== undefined || opts.subagent !== undefined) return null
  const flags = {
    ...(opts.automatic ? { automatic: true } : {}),
    ...(opts.untrusted ? { untrusted: true } : {}),
    ...(opts.contaminated ? { contaminated: true } : {})
  }
  if (opts.taskId !== undefined) return { kind: 'task-run', payload: { taskId: opts.taskId, brief: userText, ...flags } }
  const am = opts.agentMessage
  return {
    kind: 'user-message',
    payload: {
      text: userText,
      ...(images?.length ? { images } : {}),
      ...(opts.respondedTo !== undefined ? { respondedTo: opts.respondedTo } : {}),
      ...(opts.initiator ? { initiator: opts.initiator } : {}),
      ...(am
        ? {
            fromAgentId: am.fromAgentId,
            fromAgentName: am.fromAgentName,
            hop: am.hop,
            ...(am.threadId ? { threadId: am.threadId } : {}),
            ...(am.autoReply ? { autoReply: true } : {}),
            ...(am.messageType ? { messageType: am.messageType } : {}),
            ...(am.userRequested ? { userRequested: true } : {})
          }
        : {}),
      ...flags,
      ...(opts.extraMeta ? { extraMeta: opts.extraMeta } : {}),
      ...(opts.readingPage ? { readingPage: opts.readingPage } : {}),
      ...(opts.squadId !== undefined ? { squadId: opts.squadId } : {})
    }
  }
}

/** Il testo del motivo per il content/preview: la lingua dell'interfaccia quando c'è l'UiText, il reason (modello) altrimenti. */
export function verdictReasonText(verdict: import('../permissions').Verdict): string {
  if (verdict.kind !== 'ask') return ''
  if (verdict.uis?.length) return verdict.uis.map((u) => formatUi(u, loopUiLanguage())).join('; ')
  return verdict.ui ? formatUi(verdict.ui, loopUiLanguage()) : verdict.reason
}

/**
 * Fase 17c (C2): l'UiText del verdetto ask (singolo o lista di motivi, per
 * run-command) da salvare in meta.ui; null se il verdetto non ne ha.
 */
export function verdictUiOf(verdict: import('../permissions').Verdict): UiText | UiText[] | null {
  if (verdict.kind !== 'ask') return null
  if (verdict.uis?.length) return verdict.uis.length === 1 ? verdict.uis[0]! : verdict.uis
  return verdict.ui ?? null
}

/** SV7: il sollecito della CHIAMATA FINALE quando brucia il fusibile. */
export const STEPS_LIMIT_NUDGE =
  'You reached the step limit of this turn: tell the user in plain text what you did, what you found and what is left, so they can say "continue".'

/** SV7: il sollecito della CHIAMATA FINALE quando ferma una protezione della serie. */
export const toolStuckNudge = (tool: string): string =>
  `You were stopped for repeating ${tool} without progress: tell the user in plain text what you did, what you found, where you got stuck and what else could be tried.`

/**
 * Fase token · nucleo (R8.2): la riga che CHIUDE il result della spawn
 * riuscita — il modello piccolo lancia un figlio e poi cerca da sé gli altri
 * pezzi (eval: caso 21). L'istruzione più recente vince: sta in CODA.
 * Il simulatore dell'eval la usa per lo stesso result.
 */
export const SPAWN_SIBLINGS_RULE = 'Spawn the other independent pieces now, in this same turn; do not research them yourself.'
/** In the chat of a person one request is one job, and the chat is theirs again at once. */
export const HANDED_OVER_RULE = 'If the request has other independent pieces, spawn them now. Otherwise close with ONE sentence to the user: what you understood and what will be ready. Do not research it yourself.'

/**
 * T1: le attese di check_subagent SENZA novità, CONSECUTIVE per figlio (chiave
 * `<padre>:<figlio>`): la novità o lo stato terminale le azzerano. Alla
 * SECONDA di fila il result porta la riga che dice di chiudere il turno.
 */
export const subagentEmptyWaits = new Map<string, number>()

/** L'attesa di un passo del loop (il sonno breve del long-poll). */
export const subagentWaitSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// T1 (fase web-strategia): i parametri dell'attesa di check_subagent —
// l'override dei test accorcia attesa e sondaggio
export let checkSubagentWaitOpts: { maxMs: number; pollMs: number } | null = null

/** Solo per i test: attesa e sondaggio di check_subagent brevi (null = i veri). */
export function setCheckSubagentWaitForTests(opts: { maxMs: number; pollMs: number } | null): void {
  checkSubagentWaitOpts = opts
}

/** `byUser` only where a person asked for the stop: time limits and deletions call it too. */
export function interrupt(agentId: string, byUser = false): void {
  const run = running.get(agentId)
  if (!run) return
  if (byUser) run.stoppedByUser = true
  // fase 4 (0c): le approval in attesa si risolvono SUBITO con 'cancelled' —
  // prima l'abort dello stream lasciava la promise appesa fino al timeout e
  // l'entry restava pending. Le entry le marca il loop quando riprende.
  for (const cb of run.approvals.values()) cb('cancelled')
  run.approvals.clear()
  run.controller.abort()
}
