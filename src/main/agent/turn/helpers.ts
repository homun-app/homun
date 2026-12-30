// Le chiusure del turno: scrittura del transcript (add/addBase), card in
// attesa (awaitCard, askFolderAccess) e consegne all'utente (sendToUser,
// deliverSend, deliverMessageUser, deliverFinalText). Erano dentro runTurn.
import { promoteReply, appendEntry, db, updateTask, updateEntryMeta, getSetting, getEntries, type AppendEntry } from '../../store/db'
import { deliveryWindowOf, type DeliveryWindowConfig } from '../../../shared/delivery-window'
import { recordPendingApproval } from '../../store/approvals-center'
import { noteSeenUrls } from '../seen-urls'
import { waitForAnswer, type Answer } from '../approval-wait'
import { toolResultFingerprint, trackToolStreak } from '../loop-guard'
import { closeSubagent } from '../../store/subagents'
import { onSubagentTerminal } from '../../../daemon/subagent-ops'
import { emitNeedsInput, setStatus, setApprovalStatus, approvalStatusOfDecision, loopUiLanguage, appendSend, emitLastEntry, uiSystemEntry } from './shared'
import { randomUUID } from 'node:crypto'
import { ui, formatUi } from '../../../shared/ui-text'
import { UI } from '../../../shared/ui-messages'
import { hasRawToolCallBlocks, stripTextToolCallBlocks } from '../text-tool-calls'
import { emptySendResult, isDuplicateSend, alreadyDeliveredResult, MAX_DELIVERED_PER_TURN, turnCapResult, messageCapResult, deliveredResultText, clampProgressMessage, MESSAGE_USER_MAX_CHARS, progressResultText, finalHeldAfterSpawn } from '../turn-sends'
import { hasSentToUserInChain, alreadySentToUserResult, nextPostDepth } from '../group-turns'
import { getGroup, addGroupMessage } from '../../store/groups'
import { queueStoryIndex } from '../../memory/history-store'
import type { TurnBase, TurnState } from './types'
import type { Approval, SendMessagePayload } from '../../../shared/types'

export function createTurnHelpers(base: TurnBase, st: TurnState) {
const addBase = (e: AppendEntry): import('../../../shared/types').TranscriptEntry => {
    // (il nome è volutamente NON «entry»: la guardia notice-severity risolve
    // le const per NOME su tutto il file, e «entry» è già di appendCard)
    const recorded = appendEntry(
      base.opts.taskId === undefined && base.opts.groupTurn === undefined && base.opts.squadId === undefined
        ? e
        : {
            ...e,
            meta: {
              ...(e.meta ?? {}),
              ...(base.opts.taskId !== undefined ? { taskId: base.opts.taskId } : {}),
              ...(base.opts.groupTurn !== undefined ? { groupId: base.opts.groupTurn.groupId } : {}),
              // Q2/Q5 (fase squadra): ogni entry del turno porta la squadra
              // (i contatori di «Fatto da soli» e «Prodotto della squadra»)
              ...(base.opts.squadId !== undefined ? { squadId: base.opts.squadId } : {})
            }
          }
    )
    // A1 (fase centro-autorizzazioni): OGNI card pendente che nasce nel turno
    // (gate, browser, computer, scambio file, delega, bozze — tutte passano da
    // qui) scrive la riga dell'indice del centro: la lettura del centro costa
    // come il numero delle richieste, non come la lunghezza delle chat
    if ((e.kind === 'approval' || e.kind === 'send-message') &&
        e.meta?.status === 'pending' && typeof e.meta?.approvalId === 'string') {
      recordPendingApproval({
        id: e.meta.approvalId, agentId: e.agentId,
        tool: String(e.meta.tool ?? ''),
        input: (e.meta.input ?? {}) as Record<string, unknown>,
        entryId: recorded.id, createdAt: recorded.createdAt
      })
    }
    return recorded
  }

const add = (e: AppendEntry): import('../../../shared/types').TranscriptEntry => {
    // Every request says when the bot had read content from outside before asking.
    const entry = addBase(e.kind === 'approval' && st.contaminated ? { ...e, meta: { ...e.meta, readExternal: true } } : e)
    // T5 (fase web-strategia): OGNI result semina gli URL visti nel turno —
    // i risultati di web_search, i link delle pagine lette (web_fetch e
    // browser portano la pagina nel result), e ciò che entra dalla memoria,
    // dalle skill e dalle pagine della Libreria
    if (e.kind === 'tool-result' && typeof e.content === 'string') {
      noteSeenUrls(base.run.seenUrls, e.content)
    }
    // SV7: la serie si aggiorna a OGNI tool-result (dopo che il risultato c'è)
    if (e.kind === 'tool-result' && !st.streakStop) {
      const tracked = base.trackedCalls.get(String(e.meta?.callId ?? ''))
      if (tracked) {
        const failed = e.meta?.error === true
        let fingerprint: string
        if (e.meta?.screenUnchanged === true) {
          fingerprint = 'screen-unchanged' // il fatto che il loop già rileva
        } else if ((tracked.name === 'computer_observe' || tracked.name === 'computer_act') && base.frameFingerprint.hash) {
          fingerprint = 'frame:' + base.frameFingerprint.hash // il FRAME, non il testo con l'ora
        } else {
          fingerprint = toolResultFingerprint(e.content)
        }
        const overLimit = tracked.name === 'computer_act' && failed && /too many actions/i.test(e.content)
        // T1 (fase web-strategia): il result di check_subagent che porta
        // NOVITÀ del figlio è progresso, non ripetizione
        const subagentNews = tracked.name === 'check_subagent' && e.meta?.subagentNews === true
        const out = trackToolStreak(st.streakState, tracked, { fingerprint, failed, ...(overLimit ? { overLimit: true } : {}), ...(subagentNews ? { progress: true } : {}) })
        st.streakState = out.state
        if (out.stop) {
          st.streakStop = out.stop
          st.lastStuckTool = tracked.name
        }
      }
    }
    return entry
  }

/**
   * Fase 12 (punto 3): chiusura di FALLIMENTO del figlio per errore del modello
   * (niente sollecito su un modello che non risponde). Se il turno è stato
   * interrotto (stop/scadenza) la riga è già terminale e closeSubagent non
   * tocca nulla; il controllo del lotto resta idempotente (wakeBatch atomico).
   */
  const failSubagent = (reason: string): void => {
    if (!base.opts.subagent || base.controller.signal.aborted) return
    const closed = closeSubagent(db(), base.opts.subagent.id, {
      status: 'failed', summary: reason, contaminated: st.contaminated, finishedAt: Date.now()
    })
    if (closed) onSubagentTerminal(db(), base.opts.subagent.id, base.emit)
  }

// le approval e gli ask_user dentro un task portano lo stato a needs_input
  // (la card in chat principale lo segnala); le risposte lo riportano a working
  const taskNeedsInput = (): void => {
    if (base.opts.taskId === undefined) return
    updateTask(base.opts.taskId, { status: 'needs_input' })
    base.emit({ type: 'tasks' })
  }

const taskWorking = (): void => {
    if (base.opts.taskId === undefined) return
    updateTask(base.opts.taskId, { status: 'working' })
    base.emit({ type: 'tasks' })
  }

/**
   * Waits for the person and closes the card. A request that expires keeps what is needed to
   * take it up again, where the bot answers to the person alone: helpers and teams tell who started them.
   */
  const awaitAnswer = async (approvalId: string, entryId: number, resumable = true): Promise<Answer> => {
    const decision = await waitForAnswer(base.agentId, base.run.approvals, approvalId)
    const { groupTurn, subagent, squadId, agentMessage, taskId } = base.opts
    if (decision === 'timeout' && resumable && !groupTurn && !subagent && squadId === undefined && !agentMessage) {
      const meta = getEntries(base.agentId).find((e) => e.id === entryId)?.meta ?? {}
      updateEntryMeta(entryId, { ...meta, resume: {
        ...(base.automatic ? { automatic: true } : {}), ...(st.contaminated ? { contaminated: true } : {}), ...(taskId !== undefined ? { taskId } : {})
      } })
    }
    // V2: il meta si RILEGGE e cambia SOLO status — l'RPC può aver già scritto
    // resolutionMode o esiti (secureinput:submit salva savedOutcome prima di
    // risolvere) e non vanno persi
    setApprovalStatus(base.agentId, entryId, approvalStatusOfDecision(decision), base.emit)
    return decision
  }

/**
   * Fase 14: una card che ASPETTA la decisione dell'utente (fill, modulo
   * sicuro, contatto, export): crea l'Approval, l'entry che la UI renderizza
   * con la sua forma (kind 'approval' o send-message), attende la decisione
   * e aggiorna lo stato dell'entry. Ritorna la decisione ('allow' vale per
   * Consenti/Salva/Esporta).
   */
  const awaitCard = async (
    approval: Approval,
    entryKind: 'approval' | 'send-message',
    content: string,
    entryMeta: Record<string, unknown>,
    resumable = true
  ): Promise<'allow' | 'deny' | 'timeout' | 'superseded' | 'cancelled'> => {
    base.run.approvals.set(approval.id, () => undefined)
    const entry = add({
      agentId: base.agentId, kind: entryKind, ...(entryKind === 'send-message' ? { role: 'assistant' as const } : { role: 'system' as const }),
      content, meta: { approvalId: approval.id, status: 'pending', ...entryMeta }
    })
    base.emit({ type: 'entries', agentId: base.agentId, entries: [entry] })
    base.emit({ type: 'approval', agentId: base.agentId, approval })
    emitNeedsInput(base.agentId, entry, content.slice(0, 80), base.emit)
    taskNeedsInput()
    setStatus(base.agentId, 'paused-for-approval', base.emit)
    const decision = await awaitAnswer(approval.id, entry.id, resumable)
    taskWorking()
    setStatus(base.agentId, 'thinking', base.emit)
    return decision
  }

/**
   * fase cartelle-mac (CM5): la CARD DI PERMESSO per una cartella del Mac.
   * Nasce quando cerca_file o leggi_file non hanno cartelle (o il percorso sta
   * fuori da tutte): la cartella proposta passa dal confine (folder-ask.ts:
   * mai una zona segreta, la casa intera o la radice), il turno aspetta la
   * scelta dell'utente e torna l'esito:
   *   · 'once' — «Solo questa volta»: la cartella vale per questo turno
   *     (run.turnFolders, in memoria: niente nel DB);
   *   · 'link' — «Collega a questo bot»: la cartella la collega la CARD con
   *     l'RPC di CM1 (agent-folders:add, sola lettura) prima di risolvere;
   *   · 'no' — «No» (o nessuna risposta): il modello riceve il rifiuto in
   *     parole, e nello stesso turno quella cartella non chiede più.
   * `raw` è la cartella proposta dal bot (null: la prima tra Documenti,
   * Scrivania e Download). È l'ENTRATA pronta per CM6 (comando_mac): la
   * card è la stessa. Torna null se non c'è niente da proporre.
   */
  const askFolderAccess = async (
    raw: unknown,
    purpose: 'cerca' | 'leggi',
    call: { id: string; name: string; arguments: string },
    input: Record<string, unknown>
  ): Promise<{ kind: 'result'; output: string; meta: Record<string, unknown> } | { kind: 'rerun'; proposal: import('../folder-ask').FolderProposal; linked: boolean }> => {
    const { proposeFolder, NO_FOLDER_PROPOSAL_OUTPUT, folderRefusedOutput } = await import('../folder-ask')
    const linked = await import('../linked-folders')
    const proposal = proposeFolder(raw, purpose, linked.boundaryContext())
    // niente da proporre (la cartella volata è privata, la casa o la radice): le parole restano allo strumento
    if (!proposal) return { kind: 'result', output: NO_FOLDER_PROPOSAL_OUTPUT, meta: { folderAsk: 'none' } }
    // nello stesso turno, su quella cartella, l'utente ha già detto di no (o non ha risposto): niente seconda card
    if (base.run.folderAsks.has(proposal.path)) return { kind: 'result', output: folderRefusedOutput(proposal.shortPath, purpose, base.run.folderAsks.get(proposal.path) === 'no'), meta: { folderAsk: 'no' } }
    const approval: Approval = { id: randomUUID(), agentId: base.agentId, tool: call.name, input, status: 'pending', createdAt: Date.now() }
    const cardUi = ui(UI.cardFolderAsk, { scopo: purpose, cartella: proposal.name, percorso: proposal.shortPath })
    const decision = await awaitCard(approval, 'send-message', formatUi(cardUi, loopUiLanguage()), {
      tool: call.name, input, ui: cardUi,
      message: { type: 'folder-ask', purpose, path: proposal.path, name: proposal.name, shortPath: proposal.shortPath, wellKnown: proposal.wellKnown, tool: call.name }
      // The command already ran: taking the request up again would run it twice.
    }, call.name !== 'comando_mac')
    if (decision !== 'allow') {
      base.run.folderAsks.set(proposal.path, decision === 'deny' ? 'no' : 'unanswered')
      return { kind: 'result', output: folderRefusedOutput(proposal.shortPath, purpose, decision === 'deny'), meta: { folderAsk: 'no' } }
    }
    // il modo lo scrive l'RPC approvals:resolve (resolutionMode nel meta della
    // card) e resolveApproval lo lascia anche al turno: la card di permesso lo
    // legge qui, appena il loop si riapre
    const entry = getEntries(base.agentId).find((e) => e.meta?.approvalId === approval.id)
    const linkedNow = (base.run.approvalModes.get(approval.id) ?? entry?.meta?.resolutionMode) === 'link'
    if (!linkedNow) base.run.turnFolders.add(proposal.path)
    // CM6: `linked` dice al chiamante se la cartella ora è del bot («Collega») o solo di questo turno
    return { kind: 'rerun', proposal, linked: linkedNow }
  }

  // Results of automatic turns arrive at once, unless the person chose a window
  const holdsAutomatic = (): boolean =>
    base.automatic && deliveryWindowOf(getSetting<Partial<DeliveryWindowConfig>>('deliveryWindow', {})).mode !== 'now'

  // The held row and its queue record are already durable. A disconnected
  // listener must not turn a successful write into a retry of the turn.
  const notifyHeld: typeof base.emit = (event) => {
    try { base.emit(event) } catch { /* chat reloads from the store */ }
  }

/**
   * Un send_to_user con le regole dei turni automatici (residuo 0b + §3bis L4):
   * il primo urgent passa, i successivi diventano non urgenti, e i non urgenti
   * restano in outbox fino alla finestra di consegna o all'apertura della chat.
   * Correzione A3: lo usa anche la chiamata di recupero, così nemmeno quella
   * svuota l'outbox di una catena automatica.
   */
  const sendToUser = (
    call: { id: string; name: string; arguments: string },
    input: Record<string, unknown>,
    truncated = false
  ): string => {
    let urgent = input.urgent === true
    if (urgent && base.automatic) {
      if (st.urgentUsed) urgent = false
      else st.urgentUsed = true
    }
    const message: SendMessagePayload = { type: 'text', text: String(input.text ?? ''), ...(urgent ? { urgent: true } : {}) }
    const hold = !urgent && holdsAutomatic()
    // correzione C3: le send dei turni di gruppo portano la CATENA (chiave
    // diversa da meta.groupId: i messaggi all'utente restano visibili in chat)
    const extra: Record<string, unknown> = { contaminated: st.contaminated, ...(hold ? { held: true } : {}) }
    if (base.opts.groupTurn) {
      extra.groupChain = { groupId: base.opts.groupTurn.groupId, rootId: base.opts.groupTurn.rootId ?? null }
    }
    const result = progressResultText(message.text, { held: hold, truncated })
    // Persist the receipt before a listener can release the held row.
    if (call.name === 'message_user') extra.resultText = result
    appendSend(base.agentId, call, message, hold ? notifyHeld : base.emit, extra, base.opts.taskId)
    return result
  }

/**
   * Fase 9 (punto 0): consegna una send_to_user con le regole del turno — un
   * testo uguale o contenuto in uno già consegnato NON viene riconsegnato
   * (0c) e dopo un messaggio non seguito da lavoro il testo diventa
   * ragionamento, non chat (0d). Il result riporta sempre l'inizio del testo
   * consegnato (0b), così il modello può verificare che è arrivato intero.
   * La usa anche la chiamata di recupero: stesse regole a fine turno.
   */
  const deliverSend = (call: { id: string; name: string; arguments: string }, input: Record<string, unknown>): string => {
    // L1.3: difesa in profondità — anche il testo di una send non porta blocchi
    const text = hasRawToolCallBlocks(String(input.text ?? '')) ? stripTextToolCallBlocks(String(input.text ?? '')) : String(input.text ?? '')
    // testo vuoto: niente messaggio vuoto in chat (visto nell'eval: un modello
    // a volte chiama send_to_user senza text)
    if (!text.trim()) return emptySendResult()
    // correzione C3: nei turni di gruppo NON di chiusura al massimo UN
    // messaggio per membro per catena — dal secondo il testo è ragionamento,
    // il riepilogo arriva alla chiusura. La chiusura ha sempre il suo messaggio.
    if (
      base.opts.groupTurn && !base.opts.groupTurn.closing &&
      hasSentToUserInChain(getEntries(base.agentId), { groupId: base.opts.groupTurn.groupId, rootId: base.opts.groupTurn.rootId ?? null })
    ) {
      add({ agentId: base.agentId, kind: 'thinking', role: 'assistant', content: text })
      emitLastEntry(base.agentId, base.emit)
      return alreadySentToUserResult()
    }
    if (isDuplicateSend(base.deliveredTexts, text)) return alreadyDeliveredResult(text)
    // fase 10 (residuo 0c): dal quarto send_to_user consegnato del turno il
    // testo è ragionamento — tre messaggi bastano per un turno di lavoro
    if (base.deliveredTexts.length >= MAX_DELIVERED_PER_TURN) {
      add({ agentId: base.agentId, kind: 'thinking', role: 'assistant', content: text })
      emitLastEntry(base.agentId, base.emit)
      return turnCapResult()
    }
    if (st.sendsSinceWork >= 1) {
      add({ agentId: base.agentId, kind: 'thinking', role: 'assistant', content: text })
      emitLastEntry(base.agentId, base.emit)
      return messageCapResult()
    }
    // fase 16b (S1.2): nel turno di CHIUSURA del coordinatore il riepilogo
    // finisce NEL GRUPPO, dove l'utente ha chiesto (non nella chat privata):
    // autore il coordinatore, flag summary, automatic. NESSUN nuovo giro —
    // planGroupTurns ignora i riepiloghi. Dedup e tetti sono già passati; il
    // result del tool resta IDENTICO (il modello non vede differenze)
    if (base.opts.groupTurn?.closing) {
      const g = getGroup(base.opts.groupTurn.groupId)
      if (g) {
        const depth = nextPostDepth(base.opts.groupTurn.readMaxDepth)
        const msg = addGroupMessage({
          groupId: g.id, authorKind: 'agent', authorId: base.agentId, authorName: base.agent.name,
          text, rootId: base.opts.groupTurn.rootId ?? null, depth, automatic: true, summary: true
        })
        // fase 16b correzioni (P1): la riga discreta della chat privata salva
        // anche ciò che serve alla STORIA del modello — meta.call e meta.message
        // come una send-message, e in meta.resultText il result ESATTO che il
        // modello ha visto nel turno (così resta identico anche se la funzione
        // cambierà). Resta una event: niente bolla in chat privata, niente
        // effetto su outbox, contatori o notifiche.
        const resultText = deliveredResultText(text, { held: false })
        const row = add({
          ...uiSystemEntry(base.agentId, 'event', ui(UI.groupSummaryPosted, { name: g.name }), {
            groupId: g.id, summaryMessageId: msg.id,
            call: { id: call.id, name: call.name, arguments: call.arguments },
            message: { type: 'text', text },
            resultText
          })
        })
        base.emit({ type: 'entries', agentId: base.agentId, entries: [row] })
        base.emit({ type: 'groups' })
        // la notifica porta ALLA SQUADRA, non alla chat privata del coordinatore
        base.emit({ type: 'agent-notify', agentId: base.agentId, kind: 'done', preview: text.slice(0, 120), at: msg.created_at, openGroupId: g.id })
        base.deliveredTexts.push(text)
        st.sendsSinceWork++
        return resultText
      }
    }
    const result = sendToUser(call, { ...input, text })
    base.deliveredTexts.push(text)
    st.sendsSinceWork++
    return result
  }

/**
   * Fase risposta (R2): consegna un progresso message_user con le regole di
   * oggi di deliverSend (dedup 0c, tetto di 3 consegnati, «niente due
   * messaggi senza lavoro in mezzo», outbox e tetto urgent dei turni
   * automatici) più il tetto di 500 caratteri: oltre si taglia e il result
   * lo dice. Il result ESATTO finisce in meta.resultText della entry (R9:
   * la storia lo ricostruisce identico a come il modello l'ha visto).
   */
  const deliverMessageUser = (call: { id: string; name: string; arguments: string }, input: Record<string, unknown>): string => {
    // L1.3: come deliverSend, il testo consegnato non contiene mai blocchi
    const raw = hasRawToolCallBlocks(String(input.text ?? '')) ? stripTextToolCallBlocks(String(input.text ?? '')) : String(input.text ?? '')
    // testo vuoto: come oggi per send_to_user, niente messaggio vuoto in chat
    if (!raw.trim()) return emptySendResult()
    const text = clampProgressMessage(raw)
    const truncated = raw.trim().length > MESSAGE_USER_MAX_CHARS
    if (isDuplicateSend(base.deliveredTexts, text)) return alreadyDeliveredResult(text)
    if (base.deliveredTexts.length >= MAX_DELIVERED_PER_TURN) {
      add({ agentId: base.agentId, kind: 'thinking', role: 'assistant', content: text })
      emitLastEntry(base.agentId, base.emit)
      return turnCapResult()
    }
    if (st.sendsSinceWork >= 1) {
      add({ agentId: base.agentId, kind: 'thinking', role: 'assistant', content: text })
      emitLastEntry(base.agentId, base.emit)
      return messageCapResult()
    }
    const result = sendToUser(call, { ...input, text }, truncated)
    base.deliveredTexts.push(text)
    st.sendsSinceWork++
    return result
  }

/**
   * Fase risposta (R1): consegna la RISPOSTA FINALE — il testo della chiamata
   * senza strumenti — con le regole comuni di deliverSend (dedup rispetto ai
   * testi già consegnati nel turno, tetto dei 3 consegnati, outbox e finestra
   * di consegna dei turni automatici), MAI come chiamata di strumento: la
   * entry dello stream DIVENTA la send-message con lo STESSO id (R6: la bolla
   * della diretta non salta e non raddoppia) e porta meta.final. Torna false
   * se le regole del turno la declinano (il testo resta ragionamento).
   * Il «niente due messaggi senza lavoro in mezzo» qui NON vale: progresso →
   * risultato è il pattern dei lavori lunghi, e la risposta è ciò che
   * l'utente aspetta (R5 non la sostituisce con niente).
   */
  const deliverFinalText = (
    rawText: string,
    streamEntry: import('../../../shared/types').TranscriptEntry
  ): boolean => {
    // L1.3: la risposta finale non contiene MAI blocchi grezzi (difesa in
    // profondità: il passo li ha già tolti dal testo del modello)
    const text = hasRawToolCallBlocks(rawText) ? stripTextToolCallBlocks(rawText) : rawText
    if (!text.trim()) return false
    // fase eval-deboli (D3): un turno che ha già lanciato subagenti e ha già
    // consegnato un messaggio all'utente NON ne consegna un secondo col testo
    // finale (il prompt dice «at most ONE line»): stessa strada del finale
    // duplicato — resta ragionamento, visibile nei Dettagli tecnici. Il
    // resoconto dei figli arriva in un turno SUCCESSIVO (SUBAGENTS_DONE),
    // dove questa regola non vale.
    if (finalHeldAfterSpawn({ spawnedThisTurn: st.spawnSucceededThisTurn, deliveredThisTurn: base.deliveredTexts.length > 0 })) return false
    if (isDuplicateSend(base.deliveredTexts, text)) return false
    // verifica: il tetto dei 3 consegnati NON vale per la risposta finale —
    // frena i progressi, ma dopo tre message_user la risposta (ciò che
    // l'utente aspetta) andava persa in silenzio come ragionamento
    // come una send non urgente dei turni automatici: la risposta finale non
    // ha flag urgent, il tetto resta quello di sempre
    const hold = holdsAutomatic()
    // il content è la risposta PULITA (i segnali spaiati tolti, R4.2): lo
    // stream può aver lasciato il testo grezzo
    const meta = {
      ...(streamEntry.meta ?? {}),
      message: { type: 'text', text },
      final: true,
      // correzioni C1: la provenienza sta sull'entry — la risposta finale di
      // un turno contaminato porta il segno, e il job della storia lo rilegge
      contaminated: st.contaminated,
      ...(hold ? { held: true } : {})
    }
    promoteReply(streamEntry.id, base.agentId, text, meta)
    const promoted = getEntries(base.agentId, streamEntry.id - 1).find((e) => e.id === streamEntry.id)
    if (promoted) (hold ? notifyHeld : base.emit)({ type: 'entries', agentId: base.agentId, entries: [promoted] })
    base.deliveredTexts.push(text)
    // fase memoria-engramma (M5): la RISPOSTA FINALE va nella storia (in coda
    // nel demone). Correzioni C1: la coda porta solo il riferimento — il
    // tainted arriva dal meta.contaminated qui sopra, il testo dal DB. I
    // progressi e i risultati dei tool non entrano mai
    if (base.replyTurn) {
      queueStoryIndex(base.agentId, { id: streamEntry.id })
    }
    return true
  }
  /**
   * Q4 (fase squadra): le righe di SOLA VISUALIZZAZIONE della timeline —
   * relay (scambi 1-a-1 tra membri) e artifact (documenti e file della
   * cartella condivisa). Non svegliano nessuno: scheduleTurnsForMessage le
   * salta per costruzione (author_kind relay/artifact).
   */
  const addTimelineRow = (kind: 'relay' | 'artifact', text: string, news = false): void => {
    if (base.opts.squadId === undefined) return
    addGroupMessage({
      groupId: base.opts.squadId, authorKind: kind, authorId: base.agentId, authorName: base.agent.name, text, news
    })
    base.emit({ type: 'groups' })
  }
  return { addTimelineRow, addBase, add, failSubagent, taskNeedsInput, taskWorking, awaitAnswer, awaitCard, askFolderAccess, sendToUser, deliverSend, deliverMessageUser, deliverFinalText }
}
