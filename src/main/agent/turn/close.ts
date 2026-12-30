import { beginCall } from '../call-usage'
// La CHIUSURA del turno: la chiusura robusta del figlio, l'esito del turno
// (in attesa, interrotto, fermato dal fusibile, finito) e il rientro del bot
// a idle. Era la coda del corpo di runTurn.
import type { TurnCtx, TurnState, Prepared } from './types'
import { RECOVERY_NO_TOOLS_RESULT, STEPS_LIMIT_NUDGE, toolStuckNudge } from './turn-helpers'
import { db } from '../../store/db'
import { llmStream, type ToolCall } from '../llm'
import { visibleReplyEntries } from '../history'
import { withSentStamp } from '../current-time'
import { nextWithDeadline } from '../stream-deadline'
import { wakeParentToolDef } from '../tools'
import { subagentClosure, autoCloseSummary, SUBAGENT_RECOVERY_NUDGE, WAKE_SUMMARY_MAX_CHARS } from '../subagents'
import { closeSubagent, updateSubagent } from '../../store/subagents'
import { onSubagentTerminal } from '../../../daemon/subagent-ops'
import { ui } from '../../../shared/ui-text'
import { UI } from '../../../shared/ui-messages'
import { uiSystemEntry, setStatus, emitLastEntry, endTurn } from './shared'

export async function closeTurn(ctx: TurnCtx, st: TurnState, turnPrep: Prepared) {
  const { agentId, emit, opts, source, sessionId, traceTurnId } = ctx
  // The last step may have read outside content: the job says so before any of the closings below hands over its result.
  if (opts.subagent && (st.contaminated || ctx.untrustedTurn)) {
    updateSubagent(db(), opts.subagent.id, { contaminated: st.contaminated, untrusted: ctx.untrustedTurn })
  }
  // ---- fase 12 (punto 3): la chiusura robusta del FIGLIO ----
  // Il turno del figlio è finito senza wake_parent (anche per MAX_STEPS o
  // risposta vuota): UNA chiamata di recupero col sollecito (solo wake_parent),
  // poi chiusura automatica — done col testo libero se c'è, failed se è vuoto.
  // Turno abortito (stop/scadenza): la riga è già terminale, qui non si tocca
  if (opts.subagent && !st.wakeDone && !ctx.controller.signal.aborted && !st.streakStop) {
    const decision = subagentClosure({ wakeCalled: false, nudged: st.subagentNudged, freeText: st.lastFreeText, modelError: false })
    if (decision.kind === 'nudge') {
      st.subagentNudged = true
      ctx.add({ ...uiSystemEntry(agentId, 'notice', ui(UI.wakeNudge)) })
      emitLastEntry(agentId, emit)
      turnPrep.messages.push({ role: 'user', content: withSentStamp(SUBAGENT_RECOVERY_NUDGE, Date.now(), turnPrep.sentZone) })
      setStatus(agentId, 'thinking', emit)
      try {
        await turnPrep.access.check()
        const finishCall = beginCall({ agentId, providerId: turnPrep.activeProvider.id, providerKind: turnPrep.activeProvider.kind,
          model: turnPrep.activeRoute.model, source: 'wake' })
        const rstream = llmStream(turnPrep.activeProvider, turnPrep.activeRoute.model, turnPrep.messages, [wakeParentToolDef], ctx.controller.signal, {
          thinking: turnPrep.turnThinking,
          modelPrices: turnPrep.modelPrices,
          sessionId: turnPrep.access.session(sessionId),
          trace: { turnId: traceTurnId, callIndex: st.traceCallIndex++ }
        })
        finishCall.observe(rstream)
        let racc = ''
        let recoveryCalls: ToolCall[] = []
        let rusage: import('../llm').LlmChunk['usage'] | undefined
        try {
          const rit = rstream[Symbol.asyncIterator]()
          let rfirst = false
          for (;;) {
            const r = await nextWithDeadline(rit, rfirst, turnPrep.deadlines)
            if (r.done) break
            const ch = r.value
            rfirst = true
            if (ch.textDelta) racc += ch.textDelta
            if (ch.toolCalls) recoveryCalls = ch.toolCalls
            if (ch.usage) rusage = ch.usage
          }
        } finally {
          finishCall(rusage, rstream)
        }
        await turnPrep.access.check()
        if (racc.trim()) st.lastFreeText = racc
        const wake = recoveryCalls.find((c) => c.name === 'wake_parent')
        if (wake && !ctx.controller.signal.aborted) {
          let winput: Record<string, unknown>
          try { winput = JSON.parse(wake.arguments || '{}') } catch { winput = {} }
          const closed = closeSubagent(db(), opts.subagent.id, {
            status: winput.status === 'failed' ? 'failed' : 'done',
            summary: String(winput.summary ?? '').slice(0, WAKE_SUMMARY_MAX_CHARS) || autoCloseSummary(st.lastFreeText),
            finishedAt: Date.now()
          })
          if (closed) onSubagentTerminal(db(), opts.subagent.id, emit)
          st.wakeDone = true
        }
      } catch {
        // la chiamata di recupero stessa fallisce: chiusura automatica sotto
      }
    }
    if (!st.wakeDone && !ctx.controller.signal.aborted) {
      const final2 = subagentClosure({ wakeCalled: false, nudged: st.subagentNudged, freeText: st.lastFreeText, modelError: false })
      if (final2.kind === 'auto-done' || final2.kind === 'auto-failed') {
        const closed = closeSubagent(db(), opts.subagent.id, {
          status: final2.kind === 'auto-done' ? 'done' : 'failed',
          summary: autoCloseSummary(st.lastFreeText),
          finishedAt: Date.now()
        })
        if (closed) onSubagentTerminal(db(), opts.subagent.id, emit)
      }
    }
  }

  // ---- fase 3: chiusura del turno con esito ----
  let finished = false
  if (turnPrep.awaitingUser) {
    endTurn(agentId, 'AWAITING_USER', emit, opts.taskId)
  } else if (ctx.controller.signal.aborted) {
    if (ctx.controller.signal.reason?.message === 'MEMORY_ACCESS_CHANGED') {
      ctx.add(uiSystemEntry(agentId, 'notice', ui(UI.memoryAccessChanged)))
      emitLastEntry(agentId, emit)
    }
    endTurn(agentId, ctx.run.superseded ? 'SUPERSEDED' : 'STOPPED', emit, opts.taskId, 'interrupt')
  } else if (!turnPrep.finished) {
    // ---- SV7 (fase schermo-vivo): il turno si ferma (fusibile o protezione
    // della serie) ma NON in silenzio. In chat privata UNA chiamata finale
    // SENZA strumenti sul percorso del recupero R5: il suo testo è la
    // risposta del turno, sotto resta la notice. Nei figli e nei gruppi la
    // chiusura resta quella di oggi (CL5 per le protezioni, chiusura robusta
    // per il fusibile) ----
    if (opts.subagent) {
      // la chiusura robusta del figlio ha già girato sopra (fusibile);
      // per una PROTEZIONE il figlio chiude stopped-loop col CASO nel summary
      if (st.streakStop && !ctx.controller.signal.aborted) {
          const closed = closeSubagent(db(), opts.subagent.id, {
            status: 'stopped-loop',
          summary: `stopped by the loop guard (${st.streakStop}${st.lastStuckTool ? ` on ${st.lastStuckTool}` : ''})`,
          finishedAt: Date.now()
        })
        if (closed) onSubagentTerminal(db(), opts.subagent.id, emit)
      }
    } else if (opts.groupTurn !== undefined) {
      // i gruppi chiudono come oggi: notice (la protezione col testo di
      // sempre, il fusibile col suo) e STOPPED, nessuna chiamata finale
      const closingNotice = st.streakStop ? ui(UI.toolLoop) : ui(UI.stepsLimit)
      ctx.add({ ...uiSystemEntry(agentId, 'notice', closingNotice) })
      emitLastEntry(agentId, emit)
    } else if (ctx.privateHumanTurn) {
      // MAI in silenzio: la chiamata finale senza strumenti
      const nudge = st.streakStop
        ? toolStuckNudge(st.lastStuckTool ?? 'the same tool')
        : STEPS_LIMIT_NUDGE
      turnPrep.messages.push({ role: 'user', content: withSentStamp(nudge, Date.now(), turnPrep.sentZone) })
      setStatus(agentId, 'thinking', emit)
      let finaleText = ''
      try {
        await turnPrep.access.check()
        const finishCall = beginCall({ agentId, providerId: turnPrep.activeProvider.id, providerKind: turnPrep.activeProvider.kind,
          model: turnPrep.activeRoute.model, source: 'wake' })
        const fstream = llmStream(turnPrep.activeProvider, turnPrep.activeRoute.model, turnPrep.messages, [], ctx.controller.signal, {
          thinking: turnPrep.turnThinking,
          modelPrices: turnPrep.modelPrices,
          sessionId: turnPrep.access.session(sessionId),
          trace: { turnId: traceTurnId, callIndex: st.traceCallIndex++ }
        })
        finishCall.observe(fstream)
        let fUsage: import('../llm').LlmChunk['usage'] | undefined
        let fToolCalls: ToolCall[] = []
        try {
          const fit = fstream[Symbol.asyncIterator]()
          for (;;) {
            const r = await nextWithDeadline(fit, false, turnPrep.deadlines)
            if (r.done) break
            const ch = r.value
            if (ch.textDelta) finaleText += ch.textDelta
            if (ch.toolCalls) fToolCalls = ch.toolCalls
            if (ch.usage) fUsage = ch.usage
          }
        } finally {
          finishCall(fUsage, fstream)
        }
        await turnPrep.access.check()
        // le chiamate di strumento inventate nella chiamata finale NON si
        // eseguono: valgono il result del recupero (percorso R5)
        if (fToolCalls.length) {
          turnPrep.messages.push({ role: 'assistant', content: '', toolCalls: fToolCalls })
          for (const c of fToolCalls) {
            turnPrep.messages.push({ role: 'tool', toolCallId: c.id, content: RECOVERY_NO_TOOLS_RESULT })
          }
        }
      } catch {
        // la chiamata finale stessa fallisce: resta la notice (mai il silenzio)
      }
      if (finaleText.trim() && !ctx.controller.signal.aborted) {
        const answer = st.checkAnswer?.(finaleText.trim()) ?? finaleText.trim()
        ctx.add({
          agentId, kind: 'send-message', role: 'assistant', content: answer,
          meta: { message: { type: 'text', text: answer }, finalNudge: st.streakStop ?? 'steps-limit', contaminated: st.contaminated }
        })
        emitLastEntry(agentId, emit)
      }
      const closingNotice = st.streakStop ? ui(UI.toolStuck) : ui(UI.stepsLimitContinue)
      ctx.add({ ...uiSystemEntry(agentId, 'notice', closingNotice) })
      emitLastEntry(agentId, emit)
    } else {
      // turni non di chat (task, routine…): la chiusura di oggi (notice + STOPPED)
      const closingNotice = st.streakStop ? ui(UI.toolLoop) : ui(UI.stepsLimit)
      ctx.add({ ...uiSystemEntry(agentId, 'notice', closingNotice) })
      emitLastEntry(agentId, emit)
    }
    endTurn(agentId, 'STOPPED', emit, opts.taskId, 'loop')
  } else {
    // fase risposta (R1/R5): il recupero di un turno privato senza risposta
    // vive DENTRO il loop (una sola chiamata, senza strumenti, con lo stesso
    // percorso della risposta finale) — qui la chiusura FINISHED è pulita
    endTurn(agentId, 'FINISHED', emit, opts.taskId)
    finished = true
  }
  // fase 6 (§3bis L9): agent-done = turno finito con almeno un messaggio
  // visibile (quelli trattenuti in outbox non contano: l'utente non lo
  // ha ancora visto, la notifica arriverà alla consegna... o mai)
  const last = visibleReplyEntries(turnPrep.scopedEntries(), st.turnEntryId).filter((e) => !e.meta?.held).at(-1)
  if (last && finished) emit({ type: 'agent-notify', agentId, kind: 'done', preview: last.content, at: last.createdAt })
  setStatus(agentId, 'idle', emit)
  emit({ type: 'agents' })
}
