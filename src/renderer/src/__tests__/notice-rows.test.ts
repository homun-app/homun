// RV4 (fase beta.2), punto 3 — la notice RIPETUTA si mostra una volta:
// raggruppamento nel renderer della stessa notice consecutiva senza altro in
// mezzo (con un contatore discreto). Funzione PURA sulle entry del
// transcript: l'identità è il meta.ui (id + valori) — due notice scritte in
// due lingue diverse restano LA STESSA notice — e per le entry vecchie senza
// meta.ui vale il content.
import { describe, expect, it } from 'vitest'
import { groupChatRows, groupRepeatedNotices, isSystemChatRow, LIVE_SYSTEM_GROUP_LIMIT, noticeHasAction, noticeTechDetailOf } from '../lib/notice-rows'
import { chatRowHidden } from '../lib/chat-rows'
import type { TranscriptEntry } from '../../../shared/types'

const e = (id: number, over: Partial<TranscriptEntry>): TranscriptEntry => ({
  id,
  agentId: 'bot-1',
  kind: 'notice',
  role: 'system',
  content: 'Configura prima un provider e un modello.',
  meta: null,
  createdAt: id,
  ...over
})

const notice = (id: number, content = 'Configura prima un provider e un modello.') =>
  e(id, { content, meta: { ui: { id: 'notice.configureProviderFirst' } } })

describe('RV4: la stessa notice consecutiva si mostra UNA volta', () => {
  it('due identiche di fila → un gruppo solo, repeat 2', () => {
    const out = groupRepeatedNotices([notice(1), notice(2)])
    expect(out).toHaveLength(1)
    expect(out[0]!.repeat).toBe(2)
    expect(out[0]!.entry.id).toBe(1)
  })

  it('tre identiche di fila → repeat 3; poi una DIVERSA (altro id UI) → gruppo nuovo', () => {
    const other = e(4, { content: 'Coda piena: messaggio scartato.', meta: { ui: { id: 'notice.queueFull' } } })
    const out = groupRepeatedNotices([notice(1), notice(2), notice(3), other])
    expect(out).toHaveLength(2)
    expect(out[0]!.repeat).toBe(3)
    expect(out[1]!.repeat).toBe(1)
  })

  it('la stessa notice con VALORI diversi NON si raggruppa (posizione in coda diversa)', () => {
    const out = groupRepeatedNotices([
      e(1, { content: 'in coda (posizione 1)', meta: { ui: { id: 'notice.agentBusyQueued', values: { position: 1 } } } }),
      e(2, { content: 'in coda (posizione 2)', meta: { ui: { id: 'notice.agentBusyQueued', values: { position: 2 } } } })
    ])
    expect(out).toHaveLength(2)
  })

  it('qualcosa in mezzo spezza il raggruppamento (il messaggio utente conta)', () => {
    const out = groupRepeatedNotices([
      notice(1),
      e(2, { kind: 'message', role: 'user', content: 'ciao' }),
      notice(3)
    ])
    expect(out).toHaveLength(3)
    expect(out.map((g) => g.repeat)).toEqual([1, 1, 1])
  })

  it('la stessa notice scritta in due LINGUE diverse è LA STESSA (identità = meta.ui)', () => {
    const out = groupRepeatedNotices([
      e(1, { content: 'Configura prima un provider e un modello.', meta: { ui: { id: 'notice.configureProviderFirst' } } }),
      e(2, { content: 'Configure a provider and a model first.', meta: { ui: { id: 'notice.configureProviderFirst' } } })
    ])
    expect(out).toHaveLength(1)
    expect(out[0]!.repeat).toBe(2)
  })

  it('entry vecchie senza meta.ui: il content decide (uguale → gruppo, diverso → no)', () => {
    expect(groupRepeatedNotices([e(1, { meta: null }), e(2, { meta: null })])).toHaveLength(1)
    expect(groupRepeatedNotices([e(1, { meta: null }), e(2, { content: 'altro', meta: null })])).toHaveLength(2)
  })

  it('elenco vuoto → vuoto', () => {
    expect(groupRepeatedNotices([])).toEqual([])
  })
})

// ---- B2 (fase b20-bug): l'avviso che torna a ogni turno automatico ----
// Il caso visto dall'utente: in chat quattro coppie di fila «Avvio automatico»
// + «risposta vuota». Gli avvisi NON sono adiacenti (in mezzo c'è l'apertura
// di ogni turno): qui si raccolgono lo stesso — una riga sola col conteggio,
// con UNA riga di apertura davanti.
describe('B2: lo stesso avviso dopo ogni apertura automatica si raccoglie in una riga sola', () => {
  const empty = (id: number, why: string = 'reasoning') =>
    e(id, { content: 'Risposta vuota.', meta: { ui: { id: 'notice.modelEmpty', values: { why } } } })
  const wake = (id: number, initiator = 'SHELL_DONE') =>
    e(id, { kind: 'message', role: 'user', content: '<comando_finito>…', meta: { initiator } })

  it('quattro coppie di fila (apertura + avviso) → UNA apertura (lead) e UN avviso, repeat 4', () => {
    const out = groupRepeatedNotices([wake(1), empty(2), wake(3), empty(4), wake(5), empty(6), wake(7), empty(8)])
    expect(out).toHaveLength(1)
    expect(out[0]!.entry.id).toBe(2)
    expect(out[0]!.repeat).toBe(4)
    expect(out[0]!.lead?.id).toBe(1)
  })

  it('una coppia sola resta com’è: apertura e avviso, repeat 1, nessun lead', () => {
    const out = groupRepeatedNotices([wake(1), empty(2)])
    expect(out).toEqual([{ entry: expect.objectContaining({ id: 1 }), repeat: 1 }, { entry: expect.objectContaining({ id: 2 }), repeat: 1 }])
    expect(out[1]!.lead).toBeUndefined()
  })

  it('il motivo cambia (why diverso) → sono due avvisi diversi: nessun raggruppamento', () => {
    const out = groupRepeatedNotices([wake(1), empty(2, 'reasoning'), wake(3), empty(4, 'noOutput')])
    expect(out.map((g) => [g.entry.id, g.repeat])).toEqual([[1, 1], [2, 1], [3, 1], [4, 1]])
  })

  it('valgono TUTTE le aperture automatiche (routine, risvegli, [sistema], riprovo) — non il messaggio dell’utente', () => {
    const auto = groupRepeatedNotices([
      e(1, { kind: 'message', role: 'user', content: 'r', meta: { initiator: 'ROUTINE', routineTitle: 'Novità' } }),
      empty(2),
      e(3, { kind: 'message', role: 'user', content: 'r', meta: { initiator: 'CONNECTOR_INSTALLED' } }),
      empty(4),
      e(5, { kind: 'message', role: 'user', content: 'r', meta: { retryOf: 2 } }),
      empty(6)
    ])
    expect(auto).toHaveLength(1)
    expect(auto[0]!.repeat).toBe(3)
    expect(auto[0]!.lead?.id).toBe(1)
    // un messaggio dell'utente (senza initiator) in mezzo spezza: non è un'apertura automatica
    const human = groupRepeatedNotices([empty(1), e(2, { kind: 'message', role: 'user', content: 'e invece?', meta: null }), empty(3)])
    expect(human.map((g) => [g.entry.id, g.repeat])).toEqual([[1, 1], [2, 1], [3, 1]])
  })

  it('una risposta del bot in mezzo spezza (l’avviso dopo è un altro avviso)', () => {
    const reply = e(3, { kind: 'send-message', role: 'assistant', content: 'ecco', meta: { message: { type: 'text' } } })
    const out = groupRepeatedNotices([wake(1), empty(2), wake(4), reply, empty(5)])
    expect(out.map((g) => g.entry.id)).toEqual([1, 2, 4, 3, 5])
    expect(out.every((g) => g.repeat === 1)).toBe(true)
  })

  it('più aperture di fila fra un avviso e l’altro: una riga sola davanti, quella che precedeva il PRIMO avviso', () => {
    const out = groupRepeatedNotices([wake(1), empty(2), wake(3), wake(4), empty(5)])
    expect(out).toHaveLength(1)
    expect(out[0]!.entry.id).toBe(2)
    expect(out[0]).toMatchObject({ repeat: 2, lead: expect.objectContaining({ id: 1 }) })
  })

  it('davanti al primo avviso non c’è un’apertura automatica (una bolla dell’utente): l’avviso si raccoglie, senza lead', () => {
    const human = e(1, { kind: 'message', role: 'user', content: 'le novità?', meta: null })
    const out = groupRepeatedNotices([human, empty(2), wake(3), empty(4)])
    expect(out).toHaveLength(2)
    expect(out[1]!.repeat).toBe(2)
    expect(out[1]!.lead).toBeUndefined()
  })
})

// ---- B2: le entry INVISIBILI (ragionamento, fine turno) non spezzano il gruppo ----
// Nel transcript vero ogni turno del loop scrive: apertura · thinking · avviso ·
// evento di fine turno. La vista raccogglie gli avvisi sulle righe che MOSTRA.
describe('B2: le entry che la chat non mostra non spezzano il raggruppamento', () => {
  const empty = (id: number) => e(id, { content: 'Risposta vuota.', meta: { ui: { id: 'notice.modelEmpty', values: { why: 'reasoning' } } } })
  const wake = (id: number) => e(id, { kind: 'message', role: 'user', content: '<comando_finito>…', meta: { initiator: 'SHELL_DONE' } })
  const think = (id: number) => e(id, { kind: 'thinking', role: 'assistant', content: 'penso' })
  const turnEnd = (id: number) => e(id, { kind: 'event', role: 'system', content: 'Turno interrotto', meta: { turnEnd: 'STOPPED', stopReason: 'model-error' } })
  const turn = (i: number) => [wake(i * 4 + 1), think(i * 4 + 2), empty(i * 4 + 3), turnEnd(i * 4 + 4)]
  const hiddenByDefault = [0, 1, 2, 3].flatMap(turn).filter((x) => !chatRowHidden(x, { showReasoning: false, debugSteps: false }))
  const shownWithReasoning = [0, 1].flatMap(turn).filter((x) => !chatRowHidden(x, { showReasoning: true, debugSteps: false }))

  it('chatRowHidden: di default non si mostrano thinking, summary, fine turno, tool-call e tool-result; un [sistema] sì', () => {
    const view = { showReasoning: false, debugSteps: false }
    expect(chatRowHidden(think(1), view)).toBe(true)
    expect(chatRowHidden(e(2, { kind: 'summary', role: 'assistant', content: 'riepilogo' }), view)).toBe(true)
    expect(chatRowHidden(turnEnd(3), view)).toBe(true)
    expect(chatRowHidden(e(4, { kind: 'tool-call', role: 'assistant', content: 'run-command' }), view)).toBe(true)
    expect(chatRowHidden(e(5, { kind: 'tool-result', role: 'system', content: 'ok' }), view)).toBe(true)
    expect(chatRowHidden(wake(6), view)).toBe(false)
    expect(chatRowHidden(empty(7), view)).toBe(false)
    expect(chatRowHidden(e(8, { kind: 'message', role: 'user', content: 'ciao', meta: null }), view)).toBe(false)
    // ciò che resta in attesa nell'outbox non si mostra
    expect(chatRowHidden(e(9, { kind: 'send-message', role: 'assistant', content: 'x', meta: { held: true } }), view)).toBe(true)
  })

  it('con «Mostra il ragionamento» il ragionamento SI VEDE: allora spezza il gruppo', () => {
    expect(chatRowHidden(think(1), { showReasoning: true, debugSteps: false })).toBe(false)
    // otto righe, nessun gruppo: il ragionamento (2, 6) e i fine turno (4, 8) si vedono
    expect(groupRepeatedNotices(shownWithReasoning).map((g) => [g.entry.id, g.repeat])).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((id) => [id, 1]))
  })

  it('con i passaggi di debug le chiamate degli strumenti SI VEDONO: anche loro spezzano', () => {
    expect(chatRowHidden(e(1, { kind: 'tool-call', role: 'assistant', content: 'run-command' }), { showReasoning: false, debugSteps: true })).toBe(false)
  })

  it('quattro turni veri (apertura · thinking · avviso · fine turno) → sulle righe mostrate UNA apertura e UN avviso, repeat 4', () => {
    expect(hiddenByDefault.map((x) => x.id)).toEqual([1, 3, 5, 7, 9, 11, 13, 15])
    const out = groupRepeatedNotices(hiddenByDefault)
    expect(out).toHaveLength(1)
    expect(out[0]!.repeat).toBe(4)
    expect(out[0]!.lead?.id).toBe(1)
    expect(out[0]!.entry.id).toBe(3)
  })

  it('un evento che la chat MOSTRA (non di fine turno) spezza come una riga qualunque', () => {
    const shown = e(9, { kind: 'event', role: 'system', content: 'Qualcos\'altro', meta: null })
    expect(chatRowHidden(shown, { showReasoning: false, debugSteps: false })).toBe(false)
    const out = groupRepeatedNotices([wake(1), empty(2), shown, wake(4), empty(5)])
    expect(out.map((g) => [g.entry.id, g.repeat])).toEqual([[1, 1], [2, 1], [9, 1], [4, 1], [5, 1]])
  })
})

// ---- CE1 + CE2 (fase chat-eventi): righe di sistema consecutive raccolte in un gruppo ----
describe('CE1 + CE2: gruppo di eventi di sistema e ultimo problema aperto fuori', () => {
  const wake = (id: number) =>
    e(id, { kind: 'message', role: 'user', content: '<comando_finito>…', meta: { initiator: 'SHELL_DONE' } })
  const botMsg = (id: number, content = 'Ecco fatto.') =>
    e(id, { kind: 'send-message', role: 'assistant', content, meta: { message: { type: 'text' } } })
  const userMsg = (id: number, content = 'ciao') =>
    e(id, { kind: 'message', role: 'user', content, meta: null })
  const modelErr = (id: number, message = 'Request timed out.') =>
    e(id, { content: `Errore dal modello: ${message}`, meta: { ui: { id: 'notice.modelError', values: { message } } } })
  const notResponding = (id: number, why = 'no token within 150 s') =>
    e(id, { content: `Il modello non risponde (${why}): turno interrotto.`, meta: { ui: { id: 'notice.modelNotResponding', values: { why } } } })
  const discard = (id: number) =>
    e(id, { content: 'Agente occupato: messaggio scartato.', meta: { ui: { id: 'notice.agentBusyDiscard' } } })
  const plainEvent = (id: number) =>
    e(id, { kind: 'event', role: 'system', content: 'Routine aggiornata: Meteo', meta: { automation: { action: 'update', id: 1, name: 'Meteo' }, ui: { id: 'event.routineUpdate', values: { name: 'Meteo' } } } })
  const routineCreated = (id: number) =>
    e(id, { kind: 'event', role: 'system', content: 'Routine creata (in pausa): Meteo', meta: { automation: { action: 'create', id: 1, name: 'Meteo' }, ui: { id: 'event.routineCreate', values: { name: 'Meteo' } } } })
  const approval = (id: number) =>
    e(id, { kind: 'approval', role: 'system', content: 'Eseguo comando', meta: { status: 'allowed', tool: 'run-command' } })

  it('classificazione: notice, aperture automatiche ed eventi senza azione sono sistema; messaggi, card, Routine creata e approvazioni sono contenuti', () => {
    expect(isSystemChatRow(wake(1))).toBe(true)
    expect(isSystemChatRow(modelErr(2))).toBe(true)
    expect(isSystemChatRow(discard(3))).toBe(true)
    expect(isSystemChatRow(plainEvent(4))).toBe(true)
    expect(isSystemChatRow(userMsg(5))).toBe(false)
    expect(isSystemChatRow(botMsg(6))).toBe(false)
    expect(isSystemChatRow(routineCreated(7))).toBe(false)
    expect(isSystemChatRow(approval(8))).toBe(false)
    expect(isSystemChatRow(e(9, { kind: 'event', role: 'system', content: 'Riepilogo', meta: { summaryMessageId: 1, groupId: 2 } }))).toBe(false)
  })

  it('noticeHasAction riconosce gli avvisi con bottone (modello, Accessibilità, quarantena, Riprova) e non gli altri', () => {
    expect(noticeHasAction(modelErr(1))).toBe(true)
    expect(noticeHasAction(notResponding(2))).toBe(true)
    expect(noticeHasAction(e(3, { meta: { ui: { id: 'notice.computerAccessibility' } } }))).toBe(true)
    expect(noticeHasAction(e(4, { meta: { ui: { id: 'notice.memoryQuarantined' }, memoryId: 'm1' } }))).toBe(true)
    expect(noticeHasAction(e(5, { meta: { ui: { id: 'notice.configureProviderFirst' } } }))).toBe(true)
    expect(noticeHasAction(e(6, { meta: { ui: { id: 'notice.needModel' } } }))).toBe(true)
    expect(noticeHasAction(e(7, { meta: { ui: { id: 'notice.modelEmpty', values: { why: 'reasoning' } }, retry: { kind: 'user-message' } } }))).toBe(true)
    expect(noticeHasAction(e(8, { meta: { ui: { id: 'notice.modelEmpty', values: { why: 'reasoning' } } } }))).toBe(false)
    expect(noticeHasAction(discard(9))).toBe(false)
  })

  it('un gruppo di UNA sola riga resta com’è, senza intestazione', () => {
    const out = groupChatRows([botMsg(1), wake(2), botMsg(3)])
    expect(out.map((x) => x.kind)).toEqual(['row', 'row', 'row'])
    expect(out[1]).toEqual({ kind: 'row', entry: expect.objectContaining({ id: 2 }), repeat: 1 })
    // anche 4 notice identiche consecutive collassate in una sola riga (repeat 4) restano senza intestazione
    const same = groupChatRows([botMsg(1), discard(2), discard(3), discard(4), discard(5), botMsg(6)])
    expect(same.map((x) => x.kind)).toEqual(['row', 'row', 'row'])
    expect(same[1]).toMatchObject({ kind: 'row', entry: { id: 2 }, repeat: 4 })
  })

  it('errore superato (seguito da risposta del bot) → sta DENTRO il gruppo; intestazione con al massimo 2 tipi + «…»', () => {
    const out = groupChatRows([
      botMsg(1),
      wake(2),
      modelErr(3, 'Request timed out.'),
      wake(4),
      modelErr(5, 'Request timed out.'),
      wake(6),
      notResponding(7),
      wake(8),
      discard(9),
      botMsg(10)
    ])
    expect(out.map((x) => x.kind)).toEqual(['row', 'system-group', 'row'])
    const grp = out[1]!
    if (grp.kind !== 'system-group') throw new Error('expected system-group')
    expect(grp.live).toBe(false)
    expect(grp.hiddenBefore).toBe(0)
    // 4 avvii automatici, 3 errori del modello, 1 messaggio scartato → primi 2 tipi + hasMoreTypes
    expect(grp.headerCounts).toEqual([
      { kind: 'automaticOpening', count: 4 },
      { kind: 'modelError', count: 3 }
    ])
    expect(grp.hasMoreTypes).toBe(true)
    // dentro il gruppo le due modelError identiche dopo wake si contano repeat: 2
    expect(grp.rows.some((r) => r.entry.id === 3 && r.repeat === 2)).toBe(true)
  })

  it('CE2: errore aperto in fondo (senza contenuto dopo) → resta FUORI dal gruppo, sotto, da solo', () => {
    const out = groupChatRows([
      botMsg(1),
      wake(2),
      discard(3),
      modelErr(4, 'Request timed out.')
    ])
    expect(out.map((x) => x.kind)).toEqual(['row', 'system-group', 'row'])
    const grp = out[1]!
    if (grp.kind !== 'system-group') throw new Error('expected system-group')
    expect(grp.rows.map((r) => r.entry.id)).toEqual([2, 3])
    expect(out[2]).toMatchObject({ kind: 'row', entry: { id: 4 }, repeat: 1 })
  })

  it('CE2: se tirando fuori l’errore aperto resta UNA sola riga prima, anche quella resta senza intestazione', () => {
    const out = groupChatRows([botMsg(1), wake(2), modelErr(3)])
    expect(out.map((x) => x.kind)).toEqual(['row', 'row', 'row'])
    expect(out.map((x) => (x.kind === 'row' ? x.entry.id : -1))).toEqual([1, 2, 3])
  })

  it('keeps a trailing output limit visible without offering another action', () => {
    const limit = e(6, { content: 'Output cut', meta: { ui: { id: 'notice.outputLimit' } } })
    const run = [wake(1), modelErr(2), modelErr(3), modelErr(4), modelErr(5), limit]
    expect(noticeHasAction(limit)).toBe(false)
    expect(groupChatRows(run)).toMatchObject([{ kind: 'system-group' }, { kind: 'row', entry: { id: 6 } }])
    expect(groupChatRows([...run, botMsg(7)])).toMatchObject([{ kind: 'system-group' }, { kind: 'row', entry: { id: 7 } }])
    expect(groupChatRows(run, { working: true })).toMatchObject([{ kind: 'system-group', live: true }])
  })

  it('CE2: un avviso SENZA azione in fondo (es. scartato) va DENTRO il gruppo', () => {
    const out = groupChatRows([botMsg(1), wake(2), discard(3)])
    expect(out.map((x) => x.kind)).toEqual(['row', 'system-group'])
    const grp = out[1]!
    if (grp.kind !== 'system-group') throw new Error('expected system-group')
    expect(grp.rows.map((r) => r.entry.id)).toEqual([2, 3])
  })

  it('CE2: memoria in quarantena o Accessibilità in fondo restano fuori; superate da un contenuto entrano nel gruppo', () => {
    const quar = e(3, { content: 'Una cosa da ricordare aspetta la tua conferma.', meta: { ui: { id: 'notice.memoryQuarantined' }, memoryId: 'm1' } })
    const open = groupChatRows([wake(1), discard(2), quar])
    expect(open.map((x) => x.kind)).toEqual(['system-group', 'row'])
    expect(open[1]).toMatchObject({ kind: 'row', entry: { id: 3 } })
    const closed = groupChatRows([wake(1), discard(2), quar, botMsg(4)])
    expect(closed.map((x) => x.kind)).toEqual(['system-group', 'row'])
    if (closed[0]!.kind !== 'system-group') throw new Error('expected system-group')
    expect(closed[0]!.rows.map((r) => r.entry.id)).toEqual([1, 2, 3])
  })

  it('CE1: gruppo vivo mentre il bot lavora con più di 6 righe → live=true, visibili le ultime 6, hiddenBefore=+N', () => {
    expect(LIVE_SYSTEM_GROUP_LIMIT).toBe(6)
    const rows = [
      botMsg(1),
      wake(2),
      discard(3),
      wake(4),
      plainEvent(5),
      wake(6),
      notResponding(7),
      wake(8),
      modelErr(9, '502 Bad Gateway')
    ]
    const liveOut = groupChatRows(rows, { working: true })
    expect(liveOut.map((x) => x.kind)).toEqual(['row', 'system-group'])
    const grp = liveOut[1]!
    if (grp.kind !== 'system-group') throw new Error('expected system-group')
    expect(grp.live).toBe(true)
    expect(grp.rows).toHaveLength(8)
    expect(grp.visibleRows).toHaveLength(6)
    expect(grp.visibleRows.map((r) => r.entry.id)).toEqual([4, 5, 6, 7, 8, 9])
    expect(grp.hiddenBefore).toBe(2)

    // un gruppo precedente nella stessa chat NON è vivo anche se il bot sta lavorando ora
    const earlier = groupChatRows([wake(1), discard(2), botMsg(3), userMsg(4)], { working: true })
    expect(earlier[0]!.kind).toBe('system-group')
    if (earlier[0]!.kind === 'system-group') expect(earlier[0]!.live).toBe(false)
  })

  it('Routine creata e approvazioni spezzano il gruppo (sono contenuti, non righe di sistema)', () => {
    const out = groupChatRows([wake(1), discard(2), routineCreated(3), wake(4), approval(5), wake(6), discard(7)])
    expect(out.map((x) => x.kind)).toEqual(['system-group', 'row', 'row', 'row', 'system-group'])
  })

  // ---- CE4 (fase chat-eventi): la coda servita sparisce ----
  const queued = (id: number, position: number) =>
    e(id, { content: `Il bot è occupato: messaggio in coda (posizione ${position}).`, meta: { ui: { id: 'notice.agentBusyQueued', values: { position } } } })

  const tracked = (id: number, job: number) => {
    const row = queued(id, 1)
    return { ...row, meta: { ...row.meta, queueJobId: job } }
  }

  it('shows the latest queue result before older errors without losing their counts', () => {
    const failures = [modelErr(1), modelErr(2), modelErr(3), discard(4), discard(5)]
    const accepted = groupChatRows([...failures, tracked(6, 51)])[0]!
    if (accepted.kind !== 'system-group') throw Error('missing summary')
    expect(accepted.headerCounts[0]).toEqual({ kind: 'queued', count: 1 })
    expect(accepted.summary).toEqual([
      { kind: 'modelError', count: 3 }, { kind: 'discarded', count: 2 }, { kind: 'queued', count: 1 }
    ])
    expect(accepted.hasMoreTypes).toBe(true)
    const declined = groupChatRows([...failures, tracked(6, 51), discard(7)])[0]!
    if (declined.kind !== 'system-group') throw Error('missing summary')
    expect(declined.headerCounts[0]).toEqual({ kind: 'discarded', count: 3 })
  })

  it('matches identical sends individually, including a hidden widget answer', () => {
    const first = tracked(1, 21)
    const second = tracked(2, 22)
    const reply = botMsg(3)
    const start = { ...userMsg(4), meta: { queueJobId: 21, respondedTo: 7 } }
    const entries = [first, second, reply, start]
    const rows = groupChatRows([first, second, reply], { transcript: entries })
    expect(rows.map(r => r.kind === 'row' && r.entry.id)).toEqual([2, 3])
    const silent = { ...userMsg(5), meta: { queueJobId: 22 } }
    expect(groupChatRows([second, silent])).toMatchObject([{ kind: 'row', entry: { id: 5 } }])
    const failed = { ...second, meta: { ...second.meta, queueClosed: true, queueFailed: true } }
    expect(groupChatRows([discard(1), failed]).at(-1)).toMatchObject({ kind: 'row', entry: { id: 2 } })
    expect(groupChatRows([failed, silent])).toMatchObject([{ kind: 'row', entry: { id: 5 } }])
    const cancelled = { ...second, meta: { ...second.meta, queueClosed: true } }
    expect(groupChatRows([cancelled])).toHaveLength(0)
    expect(groupChatRows([cancelled], { debugSteps: true })).toHaveLength(1)
  })

  it('CE4: la coda servita (seguita da una risposta del bot) sparisce del tutto, anche da dentro il gruppo', () => {
    const out = groupChatRows([
      botMsg(1),
      wake(2),
      queued(3, 1),
      modelErr(4),
      queued(5, 2),
      botMsg(6)
    ])
    expect(out.map((x) => x.kind)).toEqual(['row', 'system-group', 'row'])
    const grp = out[1]!
    if (grp.kind !== 'system-group') throw new Error('expected system-group')
    expect(grp.rows.map((r) => r.entry.id)).toEqual([2, 4])
    expect(grp.summary.some((c) => c.kind === 'queued')).toBe(false)
    // se fra due messaggi c'era SOLO una notice di coda servita, sparisce e non lascia alcun gruppo
    const onlyQueued = groupChatRows([userMsg(1), queued(2, 1), botMsg(3)])
    expect(onlyQueued.map((x) => (x.kind === 'row' ? x.entry.id : -1))).toEqual([1, 3])
  })

  it('CE4: la coda ancora in attesa (nessuna risposta del bot dopo) resta visibile', () => {
    const out = groupChatRows([botMsg(1), userMsg(2), queued(3, 1)])
    expect(out.map((x) => (x.kind === 'row' ? x.entry.id : -1))).toEqual([1, 2, 3])
    // anche un messaggio del bot trattenuto nell'outbox (held: true) NON conta come risposta
    const withHeld = groupChatRows([
      userMsg(1),
      queued(2, 1),
      e(3, { kind: 'send-message', role: 'assistant', content: 'bozza', meta: { held: true } })
    ])
    expect(withHeld.some((x) => x.kind === 'row' && x.entry.id === 2)).toBe(true)
  })

  it('CE4: la voce di debug (debugSteps: true) rimette visibili gli avvisi di coda serviti', () => {
    const out = groupChatRows([userMsg(1), queued(2, 1), botMsg(3)], { debugSteps: true })
    expect(out.map((x) => (x.kind === 'row' ? x.entry.id : -1))).toEqual([1, 2, 3])
  })

  it('CE5: noticeTechDetailOf legge il motivo grezzo dai valori salvati in meta.ui', () => {
    expect(noticeTechDetailOf(modelErr(1, 'Request timed out.'))).toBe('Request timed out.')
    expect(noticeTechDetailOf(notResponding(2, 'no token within 150 s'))).toBe('no token within 150 s')
    expect(noticeTechDetailOf(e(3, { meta: { ui: { id: 'notice.modelFallback', values: { model: 'a', why: '503', fallback: 'b' } } } }))).toBe('503')
    expect(noticeTechDetailOf(e(4, { meta: { ui: { id: 'notice.modelError', values: { message: '   ' } } } }))).toBeNull()
    expect(noticeTechDetailOf(discard(5))).toBeNull()
  })
})

it('hides exact internal silence signals even in detail view, preserving literal conversation text', () => {
  const view = { showReasoning: true, debugSteps: true }
  const row = e(1, { kind: 'thinking', role: 'assistant', content: ' NO_RESPONSE NO_RESPONSE ' })
  expect(chatRowHidden(row, view)).toBe(true)
  expect(chatRowHidden({ ...row, content: 'NO_RESPONSE_POLICY' }, view)).toBe(false)
  expect(chatRowHidden({ ...row, kind: 'message', role: 'user' }, view)).toBe(false)
})
