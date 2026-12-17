import { assertAttempt } from '../../store/attempt'
// La chiusura SEMPRE eseguita del turno (era il finally di runTurn): sigilla il
// lotto dei figli, consegna la risposta collegata, ripulisce le consegne rimaste.
import { sealTurnBatch } from '../../../daemon/subagent-ops'
import { db, getAgent } from '../../store/db'
import { running, midTurnDeliveries, setStatus } from './shared'
import { AGENT_HOP_MAX, formatAgentMessage } from '../../../shared/agent-message'
import { addGroupMessage } from '../../store/groups'
import type { TurnCtx, TurnState } from './types'

export async function finalizeTurn(ctx: TurnCtx, st: TurnState) {
// correzione J2: il lotto di questo turno si SIGILLA alla fine del turno,
  // con QUALUNQUE esito (FINISHED, STOPPED, AWAITING_USER, SUPERSEDED,
  // errore): il padre non lancerà altro qui. Subito dopo il controllo — se
  // i figli erano già tutti finiti, il risveglio parte da qui, non dalla
  // prima consegna arrivata a metà turno
  try { assertAttempt() } catch {
    running.delete(ctx.agentId)
    midTurnDeliveries.delete(ctx.agentId)
    return
  }
  if (st.turnBatchId) sealTurnBatch(db(), st.turnBatchId, ctx.emit)

  // The terminal event is authoritative, even on early exits.
  try { st.finishWork?.() } catch { console.warn('[work] checkpoint unavailable; retained temporary observations') }
  running.delete(ctx.agentId)

// M5: consegne rimaste indietro (il turno è finito prima del confine di
  // passo) — si buttano via QUI: i job corrispondenti restano in coda e i
  // messaggi partiranno come turni nuovi (gara), senza doppioni
  midTurnDeliveries.delete(ctx.agentId)

// Q3 (fase squadra): la RISPOSTA COLLEGATA — il testo finale del turno di
  // chi riceve torna da solo al mittente del filo e lo risveglia. Non parte
  // se chi riceve ha GIÀ scritto al mittente con send_to_agent in questo
  // turno, né se QUESTO turno è già una risposta (niente cicli A↔B).
  // D3 (fase deleghe): la risposta parte SOLO se il messaggio che ha aperto
  // il turno era una RICHIESTA — un turno nato da un RISULTATO non risponde
  // da solo al mittente (niente eco: il testo va all'utente o resta nel
  // transcript); se il bot vuole chiedere altro, un send_to_agent esplicito
  // è una richiesta NUOVA che conta per i limiti. E OGNI messaggio tra bot
  // incrementa l'hop, le risposte automatiche comprese (verificato dal vivo
  // il 22/11): oltre AGENT_HOP_MAX la risposta non parte.
  if (
    !ctx.controller.signal.aborted && ctx.opts.agentMessage?.threadId && !ctx.opts.agentMessage.autoReply &&
    ctx.opts.agentMessage.messageType !== 'result' &&
    ctx.opts.agentMessage.hop + 1 <= AGENT_HOP_MAX &&
    st.threadReplyText !== null && !ctx.sentToAgentIds.has(ctx.opts.agentMessage.fromAgentId)
  ) {
    const from = getAgent(ctx.opts.agentMessage.fromAgentId)
    if (from) {
      // Q4: anche la risposta entra nella timeline della squadra
      if (ctx.opts.squadId !== undefined) {
        addGroupMessage({
          groupId: ctx.opts.squadId, authorKind: 'relay', authorId: ctx.agentId, authorName: ctx.agent.name,
          text: JSON.stringify({ to: from.id, toName: from.name, text: st.threadReplyText.slice(0, 500), reply: true })
        })
        ctx.emit({ type: 'groups' })
      }
      const { enqueueJob: enqueueReply } = await import('../../store/jobs')
      enqueueReply(db(), {
        agentId: from.id,
        kind: 'user-message',
        payload: {
          text: formatAgentMessage(ctx.agent.name, st.threadReplyText, { id: ctx.agentId, reply: true, type: 'result' }),
          initiator: 'AGENT',
          fromAgentId: ctx.agentId,
          fromAgentName: ctx.agent.name,
          toAgentId: from.id,
          hop: ctx.opts.agentMessage.hop + 1,
          threadId: ctx.opts.agentMessage.threadId,
          autoReply: true,
          messageType: 'result',
          // D1 (fase deleghe): la risposta alla delega dell'utente non
          // consuma il limite della coppia (come la domanda)
          ...(ctx.opts.agentMessage.userRequested ? { userRequested: true } : {}),
          ...(ctx.opts.squadId !== undefined ? { squadId: ctx.opts.squadId } : {}),
          // C1 (fase squadra-correzioni): il contagio attraversa la risposta
          // collegata — il valore di `contaminated` A FINE TURNO di chi
          // risponde (ha letto il web DOPO la domanda), non quello iniziale;
          // il turno di chi riceve parte contaminato (opts.contaminated) e il
          // lift F8 torna a scattare sulle sue regole allow
          ...(st.contaminated ? { contaminated: true } : {}),
          ...(ctx.automatic ? { automatic: true } : {})
        },
        runAt: Date.now(),
        now: Date.now()
      })
    }
  }

// fase risposta (R6): a fine turno, con qualunque esito, nessuna bolla di
  // diretta resta appesa (la entry promossa, quando c'è, è già in chat)
  ctx.emit({ type: 'live-reply', agentId: ctx.agentId, entryId: 0, text: '' })

// fase 8 (§3bis L7): fine del turno = niente attività in corso
  ctx.emit({ type: 'activity', agentId: ctx.agentId, activity: null })

  // lo stato del bot torna idle (se non è già offline) e la UI si riallinea
  if (getAgent(ctx.agentId)?.status !== 'offline') setStatus(ctx.agentId, 'idle', ctx.emit)
  ctx.emit({ type: 'agents' })
}
