import { beginCall } from './call-usage'
// Compaction della history (fase 4): quando la storia stimata supera il 70%
// del budget di contesto del modello (configurabile per provider/modello con
// il setting contextBudgetTokens["<providerId>/<model>"], default 32k token,
// stima caratteri/4), i turni più vecchi vengono riassunti in un'entry kind
// 'summary' con una chiamata LLM separata. buildMessages usa il summary al
// posto dei turni che copre (meta.coversUpTo); le entry RESTANO nel DB.
// Se la chiamata di riassunto fallisce si ripiega sul taglio a confine di
// turno già fatto da buildMessages: il turno non deve mai fallire.
//
// La decisione (quanto riassumere) è una funzione pura; l'orchestrazione
// (lettura entry, LLM, append) riceve la chiamata LLM iniettata.
import { getEntries, appendEntry, getSetting } from '../store/db'
import { llmStream } from './llm'
import { effectiveEntries, firstTurnFittingSummary, historyScope, stoppedByUser, turnOpenings } from './history'
import type { ModelPriceMap, ProviderConfig, SandbotEvent, TranscriptEntry } from '../../shared/types'

export const DEFAULT_CONTEXT_TOKENS = 32_000
/**
 * Soglia di compaction: si riassume quando la storia VISTA DAL MODELLO
 * (ultimo summary + entry successive) supera questa frazione del budget.
 */
export const COMPACT_THRESHOLD = 0.7
/**
 * D5 (fase deleghe): ISTERESI — il confine scelto deve riportare il resto
 * SOTTO questa frazione del budget, così il turno dopo non è già di nuovo
 * sopra soglia (il difetto del 22/11: 36 compattazioni, una per turno).
 */
export const COMPACT_TARGET = 0.45
/**
 * D5: il tetto del DIGEST sul budget del modello — oltre, si tagliano prima
 * gli output lunghi (risultati degli strumenti, ragionamento), MAI il
 * riassunto precedente.
 */
export const COMPACT_DIGEST_CAP = 0.5

/**
 * A reply this short to a digest this long is an acknowledgment or a refusal,
 * not a summary. Judged by length only: the wording changes with model and
 * language, and a short chat may well have a short summary.
 */
const MIN_SUMMARY_CHARS = 100
const MIN_SUMMARY_ABOVE_DIGEST_CHARS = 4_000
/** The new summary replaces the previous one: far shorter, it has dropped what that one kept. */
const MIN_SHARE_OF_PREVIOUS = 0.25
const PREVIOUS_WORTH_COMPARING_CHARS = 400
/**
 * After a refused summary the same model would be paid again on every turn for
 * the same poor answer. Wait for some new turns. In memory only: a restart may try at once.
 */
const TURNS_BEFORE_RETRY = 5
const refusedAt = new Map<string, number>()

export function isPoorSummary(summary: string, digest: string, previous: string | null): boolean {
  const before = previous?.trim().length ?? 0
  return (digest.length > MIN_SUMMARY_ABOVE_DIGEST_CHARS && summary.length < MIN_SUMMARY_CHARS) ||
    (before >= PREVIOUS_WORTH_COMPARING_CHARS && summary.length < before * MIN_SHARE_OF_PREVIOUS)
}

/** Stima token di una sequenza di entry (caratteri/4, come da specifica). */
export function estimateHistoryTokens(entries: TranscriptEntry[]): number {
  return Math.ceil(entries.reduce((n, e) => n + e.content.length, 0) / 4)
}

export interface CompactionPlan {
  /** id dell'ultima entry riassunta (diventa meta.coversUpTo del summary). */
  coversUpTo: number
  covered: TranscriptEntry[]
}

/**
 * Piano di compaction (puro): null se non serve. D5 (fase deleghe): il
 * chiamante passa la storia VISTA DAL MODELLO (effectiveEntries: l'ultimo
 * summary + le entry successive), non tutta la storia. Il confine è un
 * messaggio utente: il prefix riassunto è fatto di turni COMPLETI (mai un
 * tool-call a metà) e il suffix che resta al modello contiene sempre il
 * turno corrente (mai riassunto). ISTERESI: si parte solo sopra
 * COMPACT_THRESHOLD e il confine deve riportare il resto sotto
 * COMPACT_TARGET (non la soglia di partenza): si riassume il MINIMO
 * necessario per stare tranquilli per parecchi turni.
 */
export function planCompaction(entries: TranscriptEntry[], budgetTokens: number, thresholds: { start?: number; target?: number } = {}): CompactionPlan | null {
  const start = thresholds.start ?? COMPACT_THRESHOLD
  const target = thresholds.target ?? COMPACT_TARGET
  const startLimit = Math.floor(budgetTokens * start)
  const targetLimit = Math.floor(budgetTokens * target)
  if (estimateHistoryTokens(entries) <= startLimit) return null
  const openings = turnOpenings(entries)
  if (openings.length < 2) return null
  // Only after the token threshold is crossed, reserve a slot for the new
  // summary. Never skip a turn or start a second call to fill the window.
  const first = firstTurnFittingSummary(entries, openings)
  if (first === undefined) return null // the live turn alone needs the window
  const userIds = openings.map(e => e.id).filter(id => id >= first)
  // confine di turno = un messaggio utente: il prefix è TUTTO ciò che sta
  // prima (turni completi, mai un tool-call a metà; il SUMMARY non si
  // ri-assume — il suo contenuto viaggia nel digest come riassunto
  // precedente), il suffix parte da lì e contiene sempre il turno corrente.
  // Si prova dal confine più vecchio: il primo che riporta il suffix SOTTO
  // TARGET minimizza ciò che si riassume
  for (const u of userIds) {
    const covered = entries.filter((e) => e.id < u && e.kind !== 'summary')
    if (!covered.length) continue
    const suffix = entries.filter((e) => e.id >= u && e.kind !== 'summary')
    if (estimateHistoryTokens(suffix) <= targetLimit) {
      return { coversUpTo: covered[covered.length - 1]!.id, covered }
    }
  }
  // nemmeno riassumendo tutto ciò che precede il turno corrente si scende
  // sotto il target: si riassume comunque, MA solo se il prefix ha massa
  // sufficiente perché il riepilogo porti un risparmio reale (se l'overhead
  // sta nel turno corrente, il summary sarebbe solo rumore)
  const lastU = userIds[userIds.length - 1]!
  const covered = entries.filter((e) => e.id < lastU && e.kind !== 'summary')
  return covered.length && estimateHistoryTokens(covered) >= 256
    ? { coversUpTo: covered[covered.length - 1]!.id, covered }
    : null
}

/**
 * Digest testuale delle entry per la chiamata di riassunto (puro): i turni in
 * forma leggibile, con i contenuti lunghi troncati — al riepilogo bastano i
 * fatti, non gli output integrali. D5: i tagli sono PARAMETRICI (il tetto
 * del digest li stringe prima di toccare qualunque altra cosa).
 */
export function entriesToDigest(entries: TranscriptEntry[], cuts: { userCapacity?: number; message?: number; reasoning?: number; tool?: number; result?: number } = {}): string {
  const msgCut = cuts.message ?? 2000
  const reasonCut = cuts.reasoning ?? 800
  const toolCut = cuts.tool ?? 500
  const resultCut = cuts.result ?? 500
  const lines: string[] = []
  const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '…' : s)
  for (const e of entries) {
    // fase 18a (E0): le etichette sono ENGLESI — le legge il modello e con le
    // vecchie etichette italiane la compaction tendeva a riassumere in italiano
    if (e.kind === 'message' && e.role === 'user') {
      // Preserve whole instructions under pressure. For a single oversized
      // request keep the existing bounded fallback, including its ellipsis.
      const fits = cuts.userCapacity !== undefined && e.content.length <= cuts.userCapacity
      lines.push(`USER: ${fits ? e.content : cut(e.content, msgCut)}`)
    } else if (e.kind === 'message') lines.push(`ASSISTANT: ${cut(e.content, msgCut)}`)
    else if (e.kind === 'send-message') lines.push(`BOT→USER: ${cut(e.content, msgCut)}`)
    else if (e.kind === 'thinking' && e.meta?.withheld === true) continue
    else if (e.kind === 'thinking') lines.push(`(reasoning) ${cut(e.content, reasonCut)}`)
    else if (e.kind === 'summary') lines.push(`(previous summary) ${cut(e.content, msgCut)}`)
    else if (e.kind === 'tool-call') lines.push(`TOOL ${e.content}: ${cut(String(e.meta?.arguments ?? ''), toolCut)}`)
    else if (e.kind === 'tool-result') lines.push(`RESULT: ${cut(e.content, resultCut)}`)
    else if (stoppedByUser(e)) lines.push('(the user pressed Stop: this work is closed unless asked for again)')
    // notice/approval/event: contabilità interna, non entra nel riepilogo
  }
  return lines.join('\n')
}

/**
 * D5: il digest INCREMENTALE — il riassunto precedente INTERO (mai tagliato)
 * più le sole entry nuove da coprire, col TETTO del digest rispettato: oltre
 * COMPACT_DIGEST_CAP del budget si stringono PRIMA i tagli degli output
 * lunghi (risultati degli strumenti, ragionamento) e, se non basta, si
 * lasciano fuori i RESULT più vecchi — il riassunto precedente non si tocca
 * mai. Se il contenuto nuovo non entra, restituisce null senza avanzare il cursore.
 */
export function incrementalDigest(
  prevSummary: string | null,
  covered: TranscriptEntry[],
  budgetTokens: number
): string | null {
  const capChars = Math.floor(budgetTokens * COMPACT_DIGEST_CAP) * 4
  const summaryLine = prevSummary?.trim() ? `(previous summary) ${prevSummary.trim()}` : null
  const head = summaryLine ? `${summaryLine}\n` : ''
  if (head.length >= capChars) return null
  // si stringono prima i tagli degli output lunghi, poi si lasciano fuori i
  // RESULT vecchi, e ULTIMO ricorso si stringono anche i messaggi — il
  // riassunto precedente non si tocca MAI
  let resultCut = 500
  let reasoningCut = 800
  let msgCut = 2000
  const userCapacity = capChars - head.length - 'USER: '.length
  const build = (rows = covered): string => head + entriesToDigest(rows, {
    userCapacity, result: resultCut, reasoning: reasoningCut, message: msgCut
  })
  let body = build()
  while (body.length > capChars && (resultCut > 60 || reasoningCut > 60)) {
    resultCut = Math.max(60, Math.floor(resultCut / 2))
    reasoningCut = Math.max(60, Math.floor(reasoningCut / 2))
    body = build()
  }
  if (body.length <= capChars) return body.length > head.length ? body : null
  // ancora sopra: i RESULT escono dal digest, dal più vecchio, finché basta
  const entries = covered.filter((e) => e.kind !== 'tool-result')
  body = build(entries)
  // Keep the historical 60-character floor for oversized requests. For
  // whole instructions allow shorter assistant excerpts before dropping turns.
  const oversized = entries.some(e => e.kind === 'message' && e.role === 'user' && e.content.length > userCapacity)
  const minMessage = oversized ? 60 : 12
  while (body.length > capChars && msgCut > minMessage) {
    msgCut = Math.max(minMessage, Math.floor(msgCut / 2))
    body = build(entries)
  }
  // Never claim coverage for a sliced transcript or the previous summary alone.
  return body.length > head.length && body.length <= capChars ? body : null
}

// When the planned prefix cannot fit, keep the longest complete prefix
// that does. The remaining turns stay visible, even above the 45% target.
function fitDigest(previous: string | null, plan: CompactionPlan, budget: number) {
  const full = incrementalDigest(previous, plan.covered, budget)
  if (full !== null) return { digest: full, coversUpTo: plan.coversUpTo }

  const starts = turnOpenings(plan.covered)
  let low = 1
  let high = starts.length - 1
  let best: { digest: string; coversUpTo: number } | null = null
  // After the minimum cuts, adding a whole turn always adds a user line.
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const prefix = plan.covered.slice(0, plan.covered.indexOf(starts[mid]!))
    const digest = incrementalDigest(previous, prefix, budget)
    if (digest === null) {
      high = mid - 1
    } else {
      best = { digest, coversUpTo: prefix.at(-1)!.id }
      low = mid + 1
    }
  }
  return best
}

/**
 * Orchestrazione: se serve, produce e persiste l'entry summary. D5 (fase
 * deleghe): la stima e il piano usano la storia VISTA DAL MODELLO
 * (effectiveEntries, lo stesso criterio di buildMessages) e il digest è
 * INCREMENTALE (il riassunto precedente + le sole entry nuove, col tetto).
 * Ritorna true se ha creato un riepilogo; qualunque errore della chiamata
 * LLM lascia il transcript invariato (fallback sul taglio a confine di
 * turno esistente) e scrive UNA riga di log con la categoria, senza testo
 * del modello. La chiamata LLM è iniettata (nei test: LLM finto).
 */
export async function maybeCompactHistory(
  agentId: string,
  providerId: string,
  model: string,
  runLlm: (digest: string) => Promise<string>,
  emit: (e: SandbotEvent) => void,
  floor = 0
): Promise<boolean> {
  const entries = historyScope(getEntries(agentId, floor))
  const budgets = getSetting<Record<string, number>>('contextBudgetTokens', {})
  const budget = budgets[`${providerId}/${model}`] ?? DEFAULT_CONTEXT_TOKENS
  const visible = effectiveEntries(entries)
  const plan = planCompaction(visible, budget)
  if (!plan) return false
  // il digest è incrementale: il riassunto precedente (se c'è, è la prima
  // entry del visible) più le SOLE entry nuove da coprire
  const prev = visible.find((e) => e.kind === 'summary')
  const retryKey = JSON.stringify([agentId, providerId, model])
  const refused = refusedAt.get(retryKey)
  if (refused !== undefined && turnOpenings(visible).filter(e => e.id > refused).length < TURNS_BEFORE_RETRY) return false
  try {
    const fit = fitDigest(prev?.content ?? null, plan, budget)
    if (!fit) return false
    const summary = (await runLlm(fit.digest)).trim()
    if (!summary) return false
    if (isPoorSummary(summary, fit.digest, prev?.content ?? null)) {
      // Nothing is saved: the original turns stay as they are.
      refusedAt.set(retryKey, entries.at(-1)!.id)
      console.log(`[compaction] Summary too short for ${agentId}: rejected, ${summary.length} characters for ${fit.digest.length}`)
      return false
    }
    refusedAt.delete(retryKey)
    const entry = appendEntry({ agentId, kind: 'summary', role: 'system', content: summary, meta: { coversUpTo: fit.coversUpTo } })
    try {
      emit({ type: 'entries', agentId, entries: [entry] })
    } catch {
      // The summary is durable. A reconnect reads it from the transcript.
      console.warn('[compaction] Summary notification failed')
    }
    return true
  } catch (e) {
    // D5: il fallimento si vede — una riga con la categoria, mai testo del
    // modello né del provider; il turno prosegue senza riepilogo (fallback)
    const category = e instanceof Error ? e.name : typeof e
    console.log(`[compaction] fallita per ${agentId}: categoria ${category}`)
    return false
  }
}

/** Chiamata LLM del riepilogo: prompt dedicato, nessun tool. */
export async function summarizeWithLlm(
  provider: ProviderConfig,
  model: string,
  digest: string,
  compactionPrompt: (digest: string) => string,
  agentId: string | null = null
): Promise<string> {
  const controller = new AbortController()
  const modelPrices = getSetting<ModelPriceMap>('providers.modelPrices', {})
  const finishCall = beginCall({ agentId, providerId: provider.id, providerKind: provider.kind, model, source: 'compaction' })
  const stream = llmStream(provider, model, [{ role: 'user', content: compactionPrompt(digest) }], [], controller.signal, { modelPrices })
  let acc = ''
  let stopped = false
  let incomplete = false
  finishCall.observe(stream)
  let usage: import('./llm').LlmChunk['usage'] | undefined
  try {
    for await (const ch of stream) {
      if (stopped || ch.toolCalls?.length || (ch.finishReason && ch.finishReason !== 'stop')) incomplete = true
      if (ch.finishReason === 'stop') stopped = true
      if (ch.textDelta) acc += ch.textDelta
      if (ch.usage) usage = ch.usage
    }
  } finally {
    finishCall(usage, stream)
  }
  // Partial text cannot replace earlier turns, even when it looks complete.
  if (!stopped || incomplete) throw Error('Incomplete compaction response')
  return acc
}
