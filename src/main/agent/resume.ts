// Piano di ripresa di un turno interrotto (crash del daemon o retry del job)
// — modulo PURO come history.ts: decide COSA riparare nel transcript prima
// di chiamare di nuovo il modello; lo applica runTurn.
//
// Un agente durevole RIPRENDE dal transcript, non ripete: il messaggio utente
// non viene riscritto e i tool con effetti esterni non vengono rieseguiti
// alla cieca (al modello arriva un esito "sconosciuto", così decide lui se e
// come verificare prima di ripetere l'azione).
import type { ReadingPageMeta, TranscriptEntry } from '../../shared/types'
import { readingPageOf } from './history'

// Only replay page references that belong to this opening, never the latest
// document in the library or an earlier, independent user request.
export function resumedPage(entries: TranscriptEntry[], opening: number, root: number, fallback?: ReadingPageMeta) {
  const start = entries.find(e => e.id === opening)
  if (!start) return fallback
  let page = readingPageOf(start) ?? fallback
  for (const e of entries) {
    if (e.id <= opening || e.agentId !== start.agentId || e.meta?.taskId !== start.meta?.taskId ||
        e.meta?.missionRoot !== start.meta?.missionRoot) continue
    if (e.kind === 'event' && e.meta?.turnEnd) break
    if (e.kind === 'message' && e.role === 'user') {
      if (e.meta?.revisionOf !== root || e.meta?.initiator || e.meta?.fromAgentId || e.meta?.queueJobId != null) break
      page = readingPageOf(e) ?? undefined
    }
    const card = e.meta?.savedDocument as { type: string; id: string; version: number } | undefined
    if (page && e.kind === 'tool-call' && ['write_document', 'edit_document'].includes(String(e.meta?.name)) &&
        card?.type === 'document' && card.id === page.id && card.version === page.version + 1) {
      page = { ...page, version: card.version }
    }
  }
  return page
}

/** The app closed while the person had not answered yet: it certainly did not run. */
export const UNANSWERED_TOOL_RESULT =
  'interrupted by a restart while waiting for the user\'s answer: this action was NOT run. If it is still needed, check the current state and make the call again: the user will be asked again.'

/** A screen call may have done its first actions before asking, and a Mac command asks for a folder after it ran: their outcome stays unknown. */
export const neverAnswered = (call: TranscriptEntry, pending: readonly TranscriptEntry[]): boolean =>
  call.meta?.name !== 'computer_act' && pending.some(a => a.id > call.id && a.meta?.tool === call.meta?.name &&
    !(call.meta?.name === 'comando_mac' && (a.meta?.message as { type?: string } | undefined)?.type === 'folder-ask'))

/** Result sintetico per una tool-call il cui esito è andato perso con l'interruzione. */
export const INTERRUPTED_TOOL_RESULT =
  'interrupted by a restart: the outcome is unknown. Check the state before repeating actions with external effects.'

export interface ResumePlan {
  /** Il turno era già concluso (ultimo entry = messaggio assistant finale): nessuna chiamata al modello. */
  alreadyComplete: boolean
  /** Approval ancora pending dell'agente: da marcare expired. */
  pendingApprovals: TranscriptEntry[]
  /** Tool-call del turno rimaste senza tool-result: ricevono un result sintetico persistito. */
  interruptedToolCalls: TranscriptEntry[]
}

/**
 * Calcola il piano di ripresa dato il transcript dell'agente e l'id dell'entry
 * che ha aperto il turno (payload.entryId del job). Il "turno" è tutto ciò che
 segue quella entry.
 */
export function planResume(entries: TranscriptEntry[], entryId: number, heldUntil = entryId): ResumePlan {
  const turn = entries.filter((e) => e.id > Math.max(entryId, heldUntil))
  const last = turn[turn.length - 1]
  // turno concluso: evento di fine turno (fase 3, meta.turnEnd) oppure —
  // transcript pre-fase 3 — messaggio assistant finale con testo e nessuna
  // tool-call dopo
  const alreadyComplete =
    turn.some((e) => e.kind === 'event' && e.meta?.turnEnd) ||
    (!!last && last.kind === 'message' && last.role === 'assistant' && last.content.trim() !== '')
  // ogni approval ancora pending dell'agente scade (anche di turni precedenti)
  const pendingApprovals = entries.filter((e) => e.meta?.status === 'pending' &&
    (e.kind === 'approval' || (e.kind === 'send-message' && typeof e.meta.approvalId === 'string')))
  // tool-call del turno senza tool-result: l'esito è andato perso con il crash
  const answered = new Set(
    turn.filter((e) => e.kind === 'tool-result').map((e) => String(e.meta?.callId ?? ''))
  )
  const interruptedToolCalls = turn.filter(
    (e) => e.kind === 'tool-call' && !answered.has(String(e.meta?.id ?? e.id))
  )
  return { alreadyComplete, pendingApprovals, interruptedToolCalls }
}

// The library version and this checkpoint commit together. Recover only
// the missing transcript records, within the originating turn and task.
export function pendingDocuments(entries: TranscriptEntry[], opening: number) {
  const root = entries.find(e=>e.id===opening)
  if (!root) return []
  const turn = entries.filter(e=>e.id>opening && e.agentId===root.agentId &&
    e.meta?.taskId===root.meta?.taskId && e.meta?.missionRoot===root.meta?.missionRoot)
  const end = turn.find(e=>e.kind==='event' && e.meta?.turnEnd)
  if (end) return []
  return turn.flatMap(e=>{
    const card = e.meta?.savedDocument as {type:'document';id:string;title:string;version:number}|undefined
    if (e.kind!=='tool-call' || card?.type!=='document' || !card.id || !Number.isInteger(card.version)) return []
    const call = {id:String(e.meta?.id),name:String(e.meta?.name),arguments:String(e.meta?.arguments ?? '{}')}
    if (!['write_document','edit_document'].includes(call.name)) return []
    const delivered = turn.some(x=>{
      const m=x.meta?.message as typeof card|undefined
      return x.kind==='send-message' && m?.type==='document' && m.id===card.id && m.version===card.version
    })
    if (delivered) return []
    const missingResult = !turn.some(x=>x.kind==='tool-result' && x.meta?.callId===call.id)
    return [{call,card,missingResult}]
  })
}

// A search result can supply a URL to open, never proof of a quoted offer.
// Replay only complete observations inside this already access-scoped turn.
export function resumedWeb(entries: TranscriptEntry[], opening: number, revision: number, root = opening,
  onRead?: (requested: string, final: string, body: string) => void) {
  const calls = new Map<string, TranscriptEntry>()
  const links: string[] = []
  let sawWeb = false
  let contaminated = false
  let page = ''
  const start = entries.findIndex(e => e.id === opening && e.kind === 'message' && e.role === 'user')
  if (start < 0) return { sawWeb, contaminated, page, links }
  for (const e of entries.slice(start + 1)) {
    const m = e.meta
    if ((e.kind === 'message' && e.role === 'user' && m?.revisionOf !== root) ||
        (e.kind === 'event' && m?.turnEnd)) break
    if (e.kind === 'tool-result' && m?.webEvidence && m.webContent) contaminated = true
    if (e.kind === 'tool-call' && e.role === 'assistant' && typeof m?.id === 'string') {
      calls.delete(m.id)
      if (m.name === 'web_search' || m.name === 'web_fetch') {
        sawWeb = true
        if (e.id > revision) calls.set(m.id, e)
        if (m.name === 'web_fetch') page = ''
      }
    }
    if (e.kind !== 'tool-result' || e.role !== 'system' || !m) continue
    if (m.browserPage || m.browserError) page = ''
    if (typeof m.callId !== 'string') continue
    const call = calls.get(m.callId)
    const name = call?.meta?.name
    calls.delete(m.callId)
    if (!name || !m.webEvidence || !m.webContent || m.webError || m.jsBuilt || m.error || m.blocked || m.denied) continue
    if (name === 'web_search') {
      links.push(e.content)
      continue
    }
    if (typeof m.finalUrl !== 'string' || !e.content.startsWith('<pagina_web url="')) continue
    const end = e.content.lastIndexOf('\n</pagina_web>')
    const header = e.content.indexOf('\n')
    if (header < 0 || end <= header) continue
    links.push(e.content)
    // Older cache hits omitted error and JS flags. Never promote one to proof.
    const body = e.content.slice(header + 1, end)
    if (body.startsWith('[already read in this turn:') && !m.cachedRead) continue
    page = body
    if (onRead) {
      let requested = ''
      try {
        const input = JSON.parse(String(call?.meta?.arguments))
        if (typeof input?.url === 'string') requested = input.url
      } catch { /* an old call can lack its requested URL */ }
      const text = body.replace(/^\[already read in this turn: same content\]\n/, '')
        .replace(/^HTTP \d+ · \d+ ms\n/, '').replace(/^\[segment from offset [^\n]+\]\n/, '')
        .replace(/\n\n\[long page: [^\n]+\]$/, '')
      if (!text.startsWith('[the page ended:')) onRead(requested, m.finalUrl, text)
    }
  }
  return { sawWeb, contaminated, page, links }
}

// Restore only provenance. A resumed turn gets fresh grants and cursor state.
// The caller has already applied the current memory access floor.
export function resumedExternalEvidence(entries: TranscriptEntry[], opening: number, agentId: string): boolean {
  const start = entries.findIndex(e => e.id === opening && e.agentId === agentId && e.kind === 'message' && e.role === 'user')
  if (start < 0) return false
  const scope = entries[start]!.meta
  const root = (scope?.work as { root?: unknown } | undefined)?.root ?? opening
  const skills = new Set<string>()
  for (let i = start + 1; i < entries.length; i++) {
    const e = entries[i]!
    if (e.agentId !== agentId || e.meta?.taskId !== scope?.taskId || e.meta?.missionRoot !== scope?.missionRoot) continue
    if (e.kind === 'event' && e.meta?.turnEnd) break
    if (e.kind === 'message' && e.role === 'user' &&
        (e.meta?.revisionOf !== root || e.meta.queueJobId !== undefined)) break
    const m = e.meta
    if (!m) continue
    // Imported skill results carry only webEvidence, also set on empty
    // searches and blocked fetches. Match the current call, never its text.
    if (e.kind === 'tool-call' && e.role === 'assistant' && typeof m.id === 'string') {
      skills.delete(m.id)
      if (m.name === 'skill') skills.add(m.id)
    }
    if (e.kind !== 'tool-result' || e.role !== 'system') continue
    const skill = typeof m.callId === 'string' && skills.delete(m.callId)
    if (m.mcpEvidence === true || m.libraryTainted || m.externalData === true) return true
    if (m.webEvidence === true &&
        (skill || m.thirdParty === true || m.browserPage === true || m.webContent === true)) return true
  }
  return false
}
