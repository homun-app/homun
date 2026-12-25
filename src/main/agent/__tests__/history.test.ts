import { describe, expect, it } from 'vitest'
import { buildMessages, buildTurnMessages, visibleReplyEntries, sendResultText } from '../history'
import { deliveredResultText } from '../turn-sends'
import type { TranscriptEntry } from '../../../shared/types'

let nextId = 1
function mk(kind: TranscriptEntry['kind'], role: TranscriptEntry['role'], content: string, meta?: Record<string, unknown>): TranscriptEntry {
  return { id: nextId++, agentId: 'a', kind, role, content, meta: meta ?? null, createdAt: nextId * 1000 }
}

const sys = 'SEI IL SISTEMA'
/** U4: il testo di un messaggio utente senza il timbro [Sent: …] in testa. */
const unstamped = (content: string): string => content.replace(/^\[Sent: [^\]\n]*\]\n\n/, '')

describe('buildMessages (§5.3)', () => {
  it('ordine cronologico: [system, user, assistant(+toolCalls), tool, user]', () => {
    const entries = [
      mk('message', 'user', 'ciao'),
      mk('message', 'assistant', 'guarda'),
      mk('tool-call', 'assistant', 'run-command', { id: 'call1', name: 'run-command', arguments: '{"command":"ls"}' }),
      mk('tool-result', 'system', 'file1\nfile2', { callId: 'call1' }),
      mk('message', 'assistant', 'ecco i file'),
      mk('message', 'user', 'grazie')
    ]
    const msgs = buildMessages(sys, entries)
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool', 'assistant', 'user'])
    expect(msgs[0]).toEqual({ role: 'system', content: sys })
    expect(msgs[2].toolCalls?.[0]).toMatchObject({ id: 'call1', name: 'run-command' })
    expect(msgs[3]).toMatchObject({ role: 'tool', toolCallId: 'call1' })
    expect(unstamped(msgs[5].content)).toBe('grazie')
  })

  it('il messaggio corrente (ultimo entry utente) compare una sola volta', () => {
    const entries = [
      mk('message', 'user', 'prima domanda'),
      mk('message', 'assistant', 'risposta'),
      mk('message', 'user', 'seconda domanda')
    ]
    const msgs = buildMessages(sys, entries)
    const currents = msgs.filter((m) => m.role === 'user' && unstamped(m.content) === 'seconda domanda')
    expect(currents).toHaveLength(1)
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user'])
  })

  it('le immagini si attaccano all’ULTIMO messaggio utente, non agli altri', () => {
    const entries = [
      mk('message', 'user', 'guarda questa foto'),
      mk('message', 'assistant', 'vedo un grafico')
    ]
    const msgs = buildMessages(sys, entries, ['BASE64=='])
    expect(msgs[1].images).toEqual(['BASE64=='])
    expect(msgs[2].images).toBeUndefined()
  })

  it('tool-call multiple della stessa risposta si aggregano in un solo messaggio assistant', () => {
    const entries = [
      mk('message', 'user', 'fai due cose'),
      mk('message', 'assistant', 'ok'),
      mk('tool-call', 'assistant', 'run-command', { id: 'c1', name: 'run-command', arguments: '{}' }),
      mk('tool-call', 'assistant', 'read-file', { id: 'c2', name: 'read-file', arguments: '{}' }),
      mk('tool-result', 'system', 'r1', { callId: 'c1' }),
      mk('tool-result', 'system', 'r2', { callId: 'c2' })
    ]
    const msgs = buildMessages(sys, entries)
    expect(msgs[2].toolCalls?.map((t) => t.id)).toEqual(['c1', 'c2'])
    expect(msgs.filter((m) => m.role === 'tool').map((m) => m.toolCallId)).toEqual(['c1', 'c2'])
  })

  it('il taglio avviene solo a confine di turno', () => {
    // 3 turni; budget 4 messaggi: il suffix deve partire da un messaggio utente
    const entries = [
      mk('message', 'user', 'turno 1'),
      mk('message', 'assistant', 'risp 1'),
      mk('message', 'user', 'turno 2'),
      mk('message', 'assistant', 'risp 2'),
      mk('message', 'user', 'turno 3'),
      mk('message', 'assistant', 'risp 3')
    ]
    const msgs = buildMessages(sys, entries, undefined, { maxMessages: 4 })
    expect(msgs[0].role).toBe('system')
    expect(msgs[1].role).toBe('user') // confine di turno, mai a metà
    expect(unstamped(msgs[1].content)).toBe('turno 2')
    expect(msgs.map((m) => unstamped(m.content))).toEqual([sys, 'turno 2', 'risp 2', 'turno 3', 'risp 3'])
  })

  it('dopo il taglio nessuna coppia tool orfana: result senza call viene scartato', () => {
    const entries = [
      mk('message', 'user', 't1'),
      mk('tool-call', 'assistant', 'run-command', { id: 'old1', name: 'run-command', arguments: '{}' }),
      mk('tool-result', 'system', 'risultato vecchio', { callId: 'old1' }),
      mk('message', 'assistant', 'vecchia risposta'),
      mk('message', 'user', 't2'),
      mk('message', 'assistant', 'nuova risposta')
    ]
    // budget 2: il suffix parte da 't2' → la coppia old1 sparisce interamente
    const msgs = buildMessages(sys, entries, undefined, { maxMessages: 2 })
    expect(msgs.some((m) => m.role === 'tool')).toBe(false)
    expect(msgs.some((m) => m.role === 'assistant' && m.toolCalls?.length)).toBe(false)
    expect(msgs.map((m) => unstamped(m.content))).toEqual([sys, 't2', 'nuova risposta'])
  })

  it('tool-call senza result (turno interrotto) → result sintetico "interrupted"', () => {
    const entries = [
      mk('message', 'user', 'esegui'),
      mk('message', 'assistant', 'sto eseguendo'),
      mk('tool-call', 'assistant', 'run-command', { id: 'pending', name: 'run-command', arguments: '{}' })
      // nessun tool-result: il turno era stato interrotto
    ]
    const msgs = buildMessages(sys, entries)
    const last = msgs[msgs.length - 1]
    expect(last.role).toBe('tool')
    expect(last.toolCallId).toBe('pending')
    expect(last.content).toBe('interrupted')
  })

  it('result orfano in testa (call tagliata ma result no) viene scartato', () => {
    // il taglio a confine di turno non lo produce quasi mai, ma il repair deve
    // reggerlo comunque: nessun messaggio tool senza call corrispondente
    const entries = [
      mk('tool-call', 'assistant', 'run-command', { id: 'cut', name: 'run-command', arguments: '{}' }),
      mk('tool-result', 'system', 'r', { callId: 'cut' }),
      mk('message', 'user', 'nuovo turno'),
      mk('message', 'assistant', 'ok')
    ]
    const msgs = buildMessages(sys, entries, undefined, { maxMessages: 3 })
    // il suffix di 3 messaggi parte comunque da un user; il result 'cut' non può restare senza la sua call
    const toolMsgs = msgs.filter((m) => m.role === 'tool')
    for (const t of toolMsgs) {
      const hasCall = msgs.some((m) => m.role === 'assistant' && m.toolCalls?.some((tc) => tc.id === t.toolCallId))
      expect(hasCall).toBe(true)
    }
  })

  it('entries noti/approval/event non entrano nella storia', () => {
    const entries = [
      mk('message', 'user', 'ciao'),
      mk('notice', 'system', 'avviso interno'),
      mk('approval', 'system', 'run-command: ls', { approvalId: 'x' }),
      mk('event', 'system', 'status'),
      mk('message', 'assistant', 'risposta')
    ]
    const msgs = buildMessages(sys, entries)
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant'])
  })

  it('residuo 2a: assistant vuoto senza tool call (stream interrotto) viene scartato', () => {
    const entries = [
      mk('message', 'user', 'ciao'),
      mk('message', 'assistant', ''),           // stream interroto prima di un token
      mk('message', 'assistant', '   '),        // solo spazi: stessa cosa
      mk('message', 'user', 'ancora ciao'),
      mk('message', 'assistant', 'ecco')
    ]
    const msgs = buildMessages(sys, entries)
    expect(msgs.filter((m) => m.role === 'assistant').map((m) => m.content)).toEqual(['ecco'])
    // nessun assistant con contenuto vuoto o di soli spazi
    for (const m of msgs) if (m.role === 'assistant') expect(m.content.trim()).not.toBe('')
  })

  it('residuo 2a: assistant vuoto seguito da tool-call → assistant con SOLO la chiamata', () => {
    const entries = [
      mk('message', 'user', 'esegui'),
      mk('message', 'assistant', ''), // il modello è passato dritto alla tool call
      mk('tool-call', 'assistant', 'run-command', { id: 'c9', name: 'run-command', arguments: '{}' }),
      mk('tool-result', 'system', 'ok', { callId: 'c9' })
    ]
    const msgs = buildMessages(sys, entries)
    const asst = msgs.find((m) => m.role === 'assistant' && m.toolCalls?.length)
    expect(asst?.content).toBe('') // contenuto testo assente: solo tool_use
    expect(asst?.toolCalls?.[0]?.id).toBe('c9')
  })
})

describe('fase 3 (§3bis L2): send-message e thinking nella storia del modello', () => {
  it('fase risposta (R9): le send di testo delle chat private tornano come TESTO assistant', () => {
    const entries = [
      mk('message', 'user', 'ciao'),
      mk('thinking', 'assistant', 'ragiono tra me'),
      // la vecchia send_to_user di una chat privata (meta.call, niente catena)
      mk('send-message', 'assistant', 'Ecco la risposta', {
        call: { id: 'call_1', name: 'send_to_user', arguments: '{"text":"Ecco la risposta"}' },
        message: { type: 'text', text: 'Ecco la risposta' }
      }),
      mk('message', 'user', 'grazie')
    ]
    const msgs = buildMessages(sys, entries)
    // thinking resta contenuto assistant…
    expect(msgs[2]).toMatchObject({ role: 'assistant', content: 'ragiono tra me' })
    // …e la vecchia send è DIVENTATA testo assistant: il modello non vede mai
    // lo schema vecchio che deve abbandonare (niente coppia chiamata/risultato)
    expect(msgs[3]).toEqual({ role: 'assistant', content: 'Ecco la risposta' })
    expect({ ...msgs[4], content: unstamped(msgs[4]!.content) }).toEqual({ role: 'user', content: 'grazie' })
  })

  it('widget → call ask_user con esito "in attesa"; respondedValue/dismissed cambiano il result', () => {
    const base = (extra: Record<string, unknown>): TranscriptEntry => mk('send-message', 'assistant', 'Sì o no?', {
      call: { id: 'w', name: 'ask_user', arguments: '{"prompt":"Sì o no?"}' },
      message: { type: 'widget', prompt: 'Sì o no?', options: [{ label: 'Sì', value: 'si' }] },
      ...extra
    })
    const user = mk('message', 'user', 'x')
    const widget = base({})
    const waiting = buildMessages(sys, [user, widget])
    expect(waiting[2]).toMatchObject({ role: 'assistant', content: '', toolCalls: [{ name: 'ask_user' }] })
    expect(waiting[3]).toMatchObject({ role: 'tool', toolCallId: `send_${widget.id}` })
    expect(waiting[3]?.content).toContain('turn ended awaiting the answer')

    const answered = buildMessages(sys, [mk('message', 'user', 'x'), base({ respondedValue: 'si' })])
    expect(answered[3]?.content).toContain('the user answered: "si"')

    const dismissed = buildMessages(sys, [mk('message', 'user', 'x'), base({ widgetDismissed: true })])
    expect(dismissed[3]?.content).toContain('dismissed')
  })

  it('bozza → call originale (meta.call) con esito dello stato; thinking vuoto escluso', () => {
    const entries = [
      mk('message', 'user', 'scrivi a x'),
      mk('thinking', 'assistant', ''),
      mk('send-message', 'assistant', 'Oggetto', {
        call: { id: 'd1', name: 'mcp__gmail__send_message', arguments: '{"to":"x@y.it"}' },
        message: { type: 'draft', channel: 'email', to: 'x@y.it', body: 'ciao', via: { tool: 'mcp__gmail__send_message', args: { to: 'x@y.it' } } },
        status: 'sent'
      })
    ]
    const draftId = entries[2]!.id
    const msgs = buildMessages(sys, entries)
    // thinking vuoto scartato; la call è quella ORIGINALE del modello
    expect(msgs.filter((m) => m.role === 'assistant' && m.content)).toHaveLength(0)
    expect(msgs[2]).toMatchObject({ role: 'assistant', content: '', toolCalls: [{ id: `send_${draftId}`, name: 'mcp__gmail__send_message' }] })
    expect(msgs[3]).toMatchObject({ role: 'tool', toolCallId: `send_${draftId}`, content: 'draft sent by the user who confirmed it' })
  })

  it('send-message senza meta.call ricade sul tool del payload (ask_user/draft_external/send_to_user)', () => {
    const entries = [
      mk('send-message', 'assistant', 'domanda?', { message: { type: 'widget', prompt: 'domanda?', options: [] } })
    ]
    const msgs = buildMessages(sys, entries)
    expect(msgs[1]?.toolCalls?.[0]).toMatchObject({ name: 'ask_user' })
  })

  it('visibleReplyEntries: estrae i messaggi visibili da una sequenza di tool call', () => {
    const entries = [
      mk('message', 'user', 'lavora'),            // apre il turno
      mk('thinking', 'assistant', 'penso'),
      mk('tool-call', 'assistant', 'run-command', { id: 'a', name: 'run-command', arguments: '{}' }),
      mk('tool-result', 'system', 'out', { callId: 'a' }),
      mk('thinking', 'assistant', 'ancora penso'),
      mk('send-message', 'assistant', 'avanzamento', { message: { type: 'text', text: 'avanzamento' } }),
      mk('tool-call', 'assistant', 'run-command', { id: 'b', name: 'run-command', arguments: '{}' }),
      mk('tool-result', 'system', 'out2', { callId: 'b' }),
      mk('send-message', 'assistant', 'risultato finale', { message: { type: 'text', text: 'risultato finale' } })
    ]
    // da una sequenza di tool call e thinking, l'utente vede SOLO le send-message
    const visible = visibleReplyEntries(entries, entries[0]!.id)
    expect(visible.map((e) => e.content)).toEqual(['avanzamento', 'risultato finale'])
    // senza send-message (turno di routine silenzioso) → nessun messaggio visibile
    expect(visibleReplyEntries(entries.slice(0, 5), entries[0]!.id)).toHaveLength(0)
  })

  // fase 8 (residuo 0a): la delega send_to_agent non è un messaggio all'utente
  it('visibleReplyEntries: le deleghe "A <nome bot>" (meta.agentSend) non contano come risposta visibile', () => {
    const entries = [
      mk('message', 'user', 'occupatene tu'),
      mk('send-message', 'assistant', 'delego al Gestore', {
        message: { type: 'text', text: 'delego al Gestore' },
        agentSend: true, toAgentId: 'agent_x', toAgentName: 'Gestore', hop: 1
      })
    ]
    // un turno notturno che ha SOLO delegato non ha risposto all'utente:
    // niente risposta visibile (e quindi niente notifica agent-done)
    expect(visibleReplyEntries(entries, entries[0]!.id)).toHaveLength(0)
    // le send-message normali restano visibili insieme alle deleghe escluse
    const withReply = [...entries, mk('send-message', 'assistant', 'fatto', { message: { type: 'text', text: 'fatto' } })]
    expect(visibleReplyEntries(withReply, withReply[0]!.id).map((e) => e.content)).toEqual(['fatto'])
  })
})

// correzione A2: la delega send_to_agent persistita lato mittente torna al
// modello come coppia chiamata/risultato coerente (sa di aver delegato)
describe('fase 7 (A2): entry di delega send_to_agent nella storia del modello', () => {
  const ARGS = '{"agentId":"b","text":"controlla la posta"}'
  const delegation = mk('send-message', 'assistant', 'controlla la posta', {
    call: { id: 'd1', name: 'send_to_agent', arguments: ARGS },
    message: { type: 'text', text: 'controlla la posta' },
    toAgentId: 'b', toAgentName: 'Specialista', hop: 1, agentSend: true
  })

  it('buildMessages: tool call send_to_agent (quella originale) + result con l\'esito della coda', () => {
    const msgs = buildMessages(sys, [mk('message', 'user', 'occupatene'), delegation])
    // [system, user, assistant(toolCalls), tool-result]
    expect(msgs[2]?.toolCalls?.[0]).toMatchObject({ id: `send_${delegation.id}`, name: 'send_to_agent', arguments: ARGS })
    expect(msgs[3]).toMatchObject({ role: 'tool', toolCallId: `send_${delegation.id}` })
    expect(msgs[3]?.content).toContain('message queued for Specialista')
    expect(msgs[3]?.content).toContain('hop 1')
  })

  it('sendResultText: la delega NON è "consegnato all\'utente"', () => {
    expect(sendResultText(delegation)).toContain('message queued for Specialista')
    expect(sendResultText(delegation)).not.toContain('delivered to the user')
  })

  // fase 9 (punto 0b): il result di una send di testo riporta l'inizio del testo
  it('sendResultText: la send di testo riporta l\'inizio di ciò che l\'utente ha ricevuto', () => {
    const sent = mk('send-message', 'assistant', 'Routine "Riepilogo mattina" creata in pausa.\nAttivala quando vuoi.', {
      call: { id: 'c1', name: 'send_to_user', arguments: '{"text":"Routine \\"Riepilogo mattina\\" creata in pausa.\\nAttivala quando vuoi."}' },
      message: { type: 'text', text: 'Routine "Riepilogo mattina" creata in pausa.\nAttivala quando vuoi.' }
    })
    expect(sendResultText(sent)).toBe('delivered to the user: "Routine "Riepilogo mattina" creata in pausa.\nAttivala quando vuoi.". Do not repeat it.')
    // held (outbox, fase 6): stessa conferma con la nota sulla consegna rinviata
    const held = mk('send-message', 'assistant', 'riepilogo notturno', {
      message: { type: 'text', text: 'riepilogo notturno' }, held: true
    })
    expect(sendResultText(held)).toContain('delivered to the user: "riepilogo notturno"')
    expect(sendResultText(held)).toContain('delivery is deferred to the next delivery window')
    // oltre 120 caratteri la preview è troncata
    const lungo = mk('send-message', 'assistant', 'L'.repeat(200), { message: { type: 'text', text: 'L'.repeat(200) } })
    expect(sendResultText(lungo)).toContain('"' + 'L'.repeat(120) + '…"')
  })
})

// fase 8: i payload task/rule senza meta.call tornano col tool che li ha creati
describe('fase 8: sendCallOf per card task e regole proposte', () => {
  it('send-message type task → create_task (mai send_to_user con argomenti fuori schema)', async () => {
    const { sendCallOf } = await import('../history')
    const task = mk('send-message', 'assistant', 'Verifica', { message: { type: 'task', taskId: 3, title: 'Verifica' } })
    expect(sendCallOf(task)).toEqual({ name: 'create_task', arguments: JSON.stringify({ title: 'Verifica', brief: 'Verifica' }) })
    const rule = mk('send-message', 'assistant', 'leggere email', { message: { type: 'rule', kind: 'allow', text: 'leggere email', why: 'perché' } })
    expect(sendCallOf(rule)).toEqual({ name: 'propose_rule_change', arguments: JSON.stringify({ kind: 'allow', text: 'leggere email', why: 'perché' }) })
    // e buildMessages li usa come coppie chiamata/risultato coerenti
    const msgs = buildMessages(sys, [task])
    expect(msgs[1]?.toolCalls?.[0]?.name).toBe('create_task')
  })
})

// fase 16b correzioni (P1): il riepilogo di chiusura del coordinatore è una
// event discreta nella chat privata, ma nella storia del modello torna come
// send_to_user — tool call + result IDENTICO a quello visto nel turno
describe('fase 16b correzioni (P1): la event del riepilogo di chiusura nella storia', () => {
  const ARGS = '{"text":"RIEPILOGO: menu e luoghi pronti."}'
  const TEXT = 'RIEPILOGO: menu e luoghi pronti.'
  const summaryRow = mk('event', 'system', 'Ho pubblicato il riepilogo nella squadra «Cena»', {
    ui: { id: 'group.summaryPosted', values: { name: 'Cena' } },
    groupId: 1, summaryMessageId: 42,
    call: { id: 'cl2', name: 'send_to_user', arguments: ARGS },
    message: { type: 'text', text: TEXT },
    resultText: deliveredResultText(TEXT, { held: false })
  })

  it('buildMessages: tool call send_to_user col testo del riepilogo + result identico a quello del turno', () => {
    const msgs = buildMessages(sys, [mk('message', 'user', 'chiudi'), summaryRow, mk('message', 'user', 'mi ricordi il riepilogo?')])
    // [system, user, assistant(toolCalls), tool, user]
    expect(msgs[2]?.toolCalls).toHaveLength(1)
    expect(msgs[2]?.toolCalls?.[0]).toMatchObject({ id: `send_${summaryRow.id}`, name: 'send_to_user', arguments: ARGS })
    expect(msgs[3]).toMatchObject({ role: 'tool', toolCallId: `send_${summaryRow.id}` })
    expect(msgs[3]?.content).toBe(deliveredResultText(TEXT, { held: false }))
    expect(msgs[3]?.content).toContain(TEXT)
  })

  it('una event QUALSIASI senza summaryMessageId resta fuori (anche con meta)', () => {
    const turnEnd = mk('event', 'system', 'Turno chiuso', { turnEnd: 'FINISHED' })
    const msgs = buildMessages(sys, [mk('message', 'user', 'ciao'), turnEnd])
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user'])
    // e la event del riepilogo SENZA meta.call (righe scritte prima della
    // correzione) resta fuori come le altre
    const old = mk('event', 'system', 'Ho pubblicato il riepilogo nella squadra «Cena»', { groupId: 1, summaryMessageId: 42 })
    const msgs2 = buildMessages(sys, [mk('message', 'user', 'ciao'), old])
    expect(msgs2.map((m) => m.role)).toEqual(['system', 'user'])
  })
})

describe('fase risposta (R9): la storia del protocollo nuovo', () => {
  it('storia mista: vecchia send_to_user e finale come testo, message_user e send di gruppo come coppie', () => {
    const entries = [
      mk('message', 'user', 'pronto?'),
      // vecchia send_to_user di chat privata → testo assistant
      mk('send-message', 'assistant', 'vecchia risposta', {
        call: { id: 'c1', name: 'send_to_user', arguments: '{"text":"vecchia risposta"}' },
        message: { type: 'text', text: 'vecchia risposta' }
      }),
      mk('message', 'user', 'un lavoro lungo'),
      // progresso message_user → coppia chiamata/risultato col result ESATTO
      mk('send-message', 'assistant', 'sto lavorando, cinque minuti', {
        call: { id: 'c2', name: 'message_user', arguments: '{"text":"sto lavorando, cinque minuti"}' },
        message: { type: 'text', text: 'sto lavorando, cinque minuti' },
        resultText: 'delivered to the user: "sto lavorando, cinque minuti". Do not repeat it.'
      }),
      mk('tool-call', 'assistant', 'run-command', { id: 'c3', name: 'run-command', arguments: '{}' }),
      mk('tool-result', 'system', 'ok', { callId: 'c3' }),
      // la risposta finale (meta.final, senza call) → testo assistant
      mk('send-message', 'assistant', 'fatto: tutto a posto', {
        message: { type: 'text', text: 'fatto: tutto a posto' },
        final: true
      }),
      mk('message', 'user', 'e nella squadra?'),
      // la send di un turno di GRUPPO (meta.groupChain) → resta coppia
      mk('send-message', 'assistant', 'riepilogo per l\'utente', {
        call: { id: 'c4', name: 'send_to_user', arguments: '{"text":"riepilogo per l\'utente"}' },
        message: { type: 'text', text: 'riepilogo per l\'utente' },
        groupChain: { groupId: 7, rootId: null }
      }),
      mk('message', 'user', 'grazie')
    ]
    const msgs = buildMessages(sys, entries)
    // la vecchia send privata è testo assistant
    expect(msgs).toContainEqual({ role: 'assistant', content: 'vecchia risposta' })
    // il progresso message_user è coppia con il result salvato
    const c2 = msgs.flatMap((m) => m.toolCalls ?? []).find((tc) => tc.id === `send_${entries[3]!.id}`)
    expect(c2).toMatchObject({ name: 'message_user', arguments: '{"text":"sto lavorando, cinque minuti"}' })
    expect(msgs).toContainEqual({
      role: 'tool', toolCallId: `send_${entries[3]!.id}`,
      content: 'delivered to the user: "sto lavorando, cinque minuti". Do not repeat it.'
    })
    // la risposta finale è testo assistant
    expect(msgs).toContainEqual({ role: 'assistant', content: 'fatto: tutto a posto' })
    // la send di gruppo resta coppia send_to_user
    const c4 = msgs.flatMap((m) => m.toolCalls ?? []).find((tc) => tc.id === `send_${entries[8]!.id}`)
    expect(c4).toMatchObject({ name: 'send_to_user' })
    expect(msgs).toContainEqual({
      role: 'tool', toolCallId: `send_${entries[8]!.id}`,
      content: 'delivered to the user: "riepilogo per l\'utente". Do not repeat it.'
    })
    // MAI un messaggio assistant vuoto
    expect(msgs.filter((m) => m.role === 'assistant' && !m.content && !m.toolCalls?.length)).toEqual([])
  })

  it('la ricostruzione è la STESSA in due chiamate successive (cache del prefisso)', () => {
    const entries = [
      mk('message', 'user', 'ciao'),
      mk('send-message', 'assistant', 'risposta', { message: { type: 'text', text: 'risposta' }, final: true }),
      mk('message', 'user', 'ancora'),
      mk('send-message', 'assistant', 'progresso', {
        call: { id: 'p1', name: 'message_user', arguments: '{"text":"progresso"}' },
        message: { type: 'text', text: 'progresso' }
      })
    ]
    const first = JSON.stringify(buildMessages(sys, entries))
    const second = JSON.stringify(buildMessages(sys, entries))
    expect(second).toBe(first)
  })

  it('sendResultText: il result ESATTO salvato vince sul calcolato (message_user col taglio)', () => {
    const e = mk('send-message', 'assistant', 'testo tagliato…', {
      call: { id: 'm1', name: 'message_user', arguments: '{}' },
      message: { type: 'text', text: 'testo tagliato…' },
      resultText: 'delivered to the user: "testo tagliato…". Do not repeat it. (your message was longer than 500 characters and was cut: never put a report or long content in message_user — the complete answer goes in your final reply text).'
    })
    expect(sendResultText(e)).toContain('longer than 500 characters')
  })
})

// ---- U4 (fase pulizia · ritocchi): l'ora di invio su OGNI messaggio utente ----
// Il timbro nasce in buildMessages dal createdAt GIÀ salvato di ogni entry
// (nessun dato nuovo nel DB): lo stesso messaggio dà sempre lo stesso testo,
// quindi il prefisso della conversazione resta identico fra un turno e
// l'altro e la cache del provider tiene.
describe('U4 — buildMessages: il timbro [Sent: …] dal createdAt salvato', () => {
  const TZ = { timeZone: 'Europe/Rome' }
  const FRI_1430Z = Date.UTC(2026, 10, 6, 14, 30)
  const sent = (e: TranscriptEntry, ms: number): TranscriptEntry => ({ ...e, createdAt: ms })

  it('il timbro sta all\'INIZIO del contenuto, poi una riga vuota e il testo', () => {
    const entries = [sent(mk('message', 'user', 'ciao'), FRI_1430Z), mk('message', 'assistant', 'ehi')]
    const msgs = buildMessages(sys, entries, undefined, TZ)
    expect(msgs[1]).toEqual({ role: 'user', content: '[Sent: Friday, 2026-11-06 15:30 (Europe/Rome)]\n\nciao' })
  })

  it('lo ricevono TUTTI i messaggi utente: utente, [sistema], da altri bot, apertura di una routine', () => {
    const entries = [
      sent(mk('message', 'user', 'ciao'), FRI_1430Z),
      sent(mk('message', 'user', '[sistema] The user connected Notion: its mcp__notion__* tools are now available.'), FRI_1430Z + 60_000),
      sent(mk('message', 'user', '<messaggio_da_agente nome="Contabile">\nfatto\n</messaggio_da_agente>', { fromAgentId: 'b', fromAgentName: 'Contabile' }), FRI_1430Z + 120_000),
      sent(mk('message', 'user', '[routine ricorrente: Controllo] guarda le scadenze'), FRI_1430Z + 180_000)
    ]
    const users = buildMessages(sys, entries, undefined, TZ).filter((m) => m.role === 'user')
    expect(users.map((m) => m.content.split('\n\n')[0])).toEqual([
      '[Sent: Friday, 2026-11-06 15:30 (Europe/Rome)]',
      '[Sent: Friday, 2026-11-06 15:31 (Europe/Rome)]',
      '[Sent: Friday, 2026-11-06 15:32 (Europe/Rome)]',
      '[Sent: Friday, 2026-11-06 15:33 (Europe/Rome)]'
    ])
    // il testo resta intero dopo la riga vuota
    expect(users[2]!.content).toBe('[Sent: Friday, 2026-11-06 15:32 (Europe/Rome)]\n\n<messaggio_da_agente nome="Contabile">\nfatto\n</messaggio_da_agente>')
  })

  it('il riassunto della compattazione NON lo riceve; assistant e tool nemmeno', () => {
    const summary = mk('summary', 'system', 'fatti e decisioni', { coversUpTo: 0 })
    const entries = [
      summary,
      sent(mk('message', 'user', 'e adesso?'), FRI_1430Z),
      mk('message', 'assistant', 'guardo'),
      mk('tool-call', 'assistant', 'run-command', { id: 'c1', name: 'run-command', arguments: '{}' }),
      mk('tool-result', 'system', 'ok', { callId: 'c1' })
    ]
    const msgs = buildMessages(sys, entries, undefined, TZ)
    expect(msgs[1]).toEqual({ role: 'user', content: '[summary of the previous turns]\nfatti e decisioni' })
    expect(msgs[2]!.content.startsWith('[Sent: ')).toBe(true)
    expect(msgs.filter((m) => m.role !== 'user' && m.content.includes('[Sent:'))).toEqual([])
  })

  it('fuso non valido: UTC', () => {
    const msgs = buildMessages(sys, [sent(mk('message', 'user', 'ciao'), FRI_1430Z)], undefined, { timeZone: 'Non/Fuso!' })
    expect(msgs[1]!.content).toBe('[Sent: Friday, 2026-11-06 14:30 (UTC)]\n\nciao')
  })

  it('stabilità: costruiti prima e dopo un messaggio NUOVO, i messaggi vecchi sono identici byte per byte', () => {
    const before = [
      sent(mk('message', 'user', 'prima domanda'), FRI_1430Z),
      mk('send-message', 'assistant', 'prima risposta', { message: { type: 'text', text: 'prima risposta' }, final: true })
    ]
    const after = [...before, sent(mk('message', 'user', 'seconda domanda'), FRI_1430Z + 300_000)]
    const a = buildMessages(sys, before, undefined, TZ)
    const b = buildMessages(sys, after, undefined, TZ)
    expect(b.slice(0, a.length).map((m) => JSON.stringify(m))).toEqual(a.map((m) => JSON.stringify(m)))
    expect(b[b.length - 1]!.content).toBe('[Sent: Friday, 2026-11-06 15:35 (Europe/Rome)]\n\nseconda domanda')
  })

  it('le entry NON cambiano: il timbro esiste solo nel contenuto per il modello', () => {
    const entries = [sent(mk('message', 'user', 'ciao'), FRI_1430Z)]
    const copy = JSON.stringify(entries)
    buildMessages(sys, entries, undefined, TZ)
    expect(JSON.stringify(entries)).toBe(copy)
    expect(entries[0]!.content).toBe('ciao')
  })
})

describe('context after a quiet presence check', () => {
  const opening = () => mk('message', 'user', 'CHECK_IN_INTERNAL', { initiator: 'LOOK_AROUND' })
  const end = () => mk('event', 'system', 'Done', { turnEnd: 'FINISHED' })
  it('omits a completed silent check from the model and the compaction input without deleting evidence', async () => {
    const { effectiveEntries } = await import('../history')
    const { entriesToDigest } = await import('../compaction')
    const rows = [
      mk('message', 'user', 'INV-42'), opening(),
      mk('thinking', 'assistant', 'transient'),
      mk('tool-call', 'assistant', 'read', { name: 'calendar', id: 'call1', arguments: '{}' }),
      mk('tool-result', 'system', 'TRANSIENT_READING', { callId: 'call1' }),
      mk('thinking', 'assistant', 'NO_RESPONSE'), end(),
      opening(), mk('thinking', 'assistant', 'NO_RESPONSE NO_RESPONSE'), end(),
      mk('message', 'user', 'Novità?')
    ]
    const saved = JSON.stringify(rows)
    expect(effectiveEntries(rows)).toEqual([rows[0], rows.at(-1)])
    for (const text of [JSON.stringify(buildMessages(sys, rows)), entriesToDigest(effectiveEntries(rows))]) {
      expect(text).toContain('INV-42')
      expect(text).toContain('Novità?')
      expect(text).not.toMatch(/CHECK_IN_INTERNAL|NO_RESPONSE|TRANSIENT_READING|transient/)
    }
    expect(JSON.stringify(rows)).toBe(saved)
  })
  it('never folds an unmatched call, approval, summary or task into a quiet check', async () => {
    const { effectiveEntries } = await import('../history')
    for (const extra of [
      mk('tool-call', 'assistant', 'read', { id: 'unmatched' }),
      mk('approval', 'system', 'Review'),
      mk('summary', 'system', 'Preserve'),
      mk('thinking', 'assistant', 'Separate', { taskId: 7 })
    ]) {
      const rows = [opening(), extra, mk('thinking', 'assistant', 'NO_RESPONSE'), end()]
      expect(effectiveEntries(rows)).toEqual([rows[0], extra, rows[3]])
    }
  })
  it('keeps visible reports, in-flight work, subsequent human openings and routine evidence', async () => {
    const { effectiveEntries } = await import('../history')
    const rows = [
      opening(), mk('send-message', 'assistant', 'Friday', { message: { type: 'text', text: 'Friday' } }), end(),
      opening(), mk('message', 'user', 'Human request'), mk('thinking', 'assistant', 'NO_RESPONSE_POLICY'), end(),
      mk('message', 'user', 'Check releases', { initiator: 'ROUTINE' }),
      mk('tool-result', 'system', '2.1.0'), mk('thinking', 'assistant', 'NO_RESPONSE'), end(),
      opening(), mk('tool-result', 'system', 'ongoing')
    ]
    expect(effectiveEntries(rows)).toEqual(rows.filter(e => e.content !== 'NO_RESPONSE'))
  })
})

describe('turn identity after compaction', () => {
  function history() {
    const old = mk('message', 'user', 'Old request')
    const request = mk('message', 'user', 'Write draft')
    const correction = mk('message', 'user', 'Shorter', { revisionOf: request.id })
    const summary = mk('summary', 'system', '/fictional-consent', { coversUpTo: old.id })
    return { old, request, correction, summary, rows: [old, request, correction, summary] }
  }

  it('keeps the original opening for expansion and attachments across a correction', () => {
    const { rows, request } = history()
    const { opening, messages } = buildTurnMessages(sys, rows, ['fresh'], { openingId: request.id, timeZone: 'UTC' })
    expect(messages[1]?.content).toContain('/fictional-consent')
    expect(messages[2]?.content).toContain('Write draft')
    expect(messages[3]?.content).toContain('Shorter')
    expect(opening).toBe(messages[2])
    expect(messages.map(m => m.images)).toEqual([undefined, undefined, ['fresh'], undefined])
  })

  it('never substitutes historical context or an in-turn correction for a missing opening', () => {
    const { old, request, correction, summary, rows } = history()
    for (const [entries, openingId, maxMessages] of [
      [rows, old.id, 40], [rows, summary.id, 40], [rows, correction.id, 40],
      [rows, request.id, 1], [[old, summary], undefined, 40]
    ] as const) {
      const result = buildTurnMessages(sys, [...entries], ['fresh'], { openingId, maxMessages, timeZone: 'UTC' })
      expect(result.opening).toBeUndefined()
      expect(result.messages.every(m => !m.images?.length)).toBe(true)
    }
  })
})

describe('Library document receipts in model history', () => {
  function documentRows(name = 'write_document') {
    const call = { id: 'aa', name, arguments: JSON.stringify({ title: 'Report', content: 'x'.repeat(8192) }) }
    const card = { type: 'document', id: 'lib_1', title: 'Report', version: 1 }
    const request = mk('message', 'user', 'write')
    const action = mk('tool-call', 'assistant', name, { ...call })
    const saved = mk('tool-result', 'system', 'saved', { callId: call.id, libraryCard: { ...card } })
    const sent = mk('send-message', 'assistant', card.title, { call, message: card })
    return { request, action, saved, sent, card, call }
  }

  it.each(['write_document', 'edit_document'])('sends %s once with both receipts', name => {
    const { request, action, saved, sent, call } = documentRows(name)
    const entries = [request, action, saved, sent]
    const before = JSON.stringify(entries)
    const out = buildMessages(sys, entries)
    expect(out).toHaveLength(4)
    expect(out[2]).toMatchObject({ role: 'assistant', toolCalls: [call] })
    expect(out[3]).toEqual({ role: 'tool', toolCallId: 'aa', content: 'saved\n' + sendResultText(sent) })
    expect(JSON.stringify(entries)).toBe(before)
    expect(visibleReplyEntries(entries, request.id)).toContain(sent)
  })

  it.each(['version', 'id', 'title', 'arguments', 'error', 'held', 'separated', 'task', 'callId', 'other'])(
    'retains a distinct card for %s', reason => {
      const { request, action, saved, sent, card, call } = documentRows(reason === 'other' ? 'unknown' : undefined)
      if (reason === 'version') card.version++
      if (reason === 'id') card.id = 'lib_2'
      if (reason === 'title') card.title = 'Another'
      if (reason === 'arguments') call.arguments = '{}'
      if (reason === 'error') saved.meta!.error = true
      if (reason === 'held') sent.meta!.held = true
      if (reason === 'task') sent.meta!.taskId = 12
      if (reason === 'callId') call.id = 'bb'
      const between = reason === 'separated' ? [mk('event', 'system', 'boundary')] : []
      const out = buildMessages(sys, [request, action, saved, ...between, sent])
      expect(out.flatMap(m => m.toolCalls ?? [])).toHaveLength(2)
      expect(out.at(-1)?.content).toBe(sendResultText(sent))
    }
  )
})

describe('Chart receipts in model history', () => {
  function chartRows() {
    const card = { type: 'chart', id: 'k1', title: 'Flow' }
    const args = { kind: 'mermaid', title: card.title, spec: 'graph TD;A-->B' }
    const call = { id: 'c1', name: 'visualize', arguments: JSON.stringify(args) }
    const request = mk('message', 'user', 'draw')
    const action = mk('tool-call', 'assistant', call.name, { ...call })
    const saved = mk('tool-result', 'system', 'saved', { callId: call.id, libraryCard: { ...card } })
    const sent = mk('send-message', 'assistant', card.title, { call, message: card })
    return { request, action, saved, sent, card, call }
  }

  it('keeps the original call and both receipts without changing the transcript', () => {
    const { request, action, saved, sent, call } = chartRows()
    const rows = [request, action, saved, sent]
    const before = JSON.stringify(rows)
    const out = buildMessages(sys, rows)
    expect(out.flatMap(m => m.toolCalls ?? [])).toEqual([call])
    expect(out.at(-1)?.content).toBe('saved\n' + sendResultText(sent))
    expect(JSON.stringify(rows)).toBe(before)
    expect(visibleReplyEntries(rows, request.id)).toContain(sent)
  })

  it.each(['task', 'agent', 'type', 'id', 'title', 'arguments', 'held', 'separated', 'error', 'name'])(
    'keeps two calls for %s', reason => {
      const { request, action, saved, sent, card, call } = chartRows()
      if (reason === 'task') sent.meta!.taskId = 2
      if (reason === 'agent') saved.agentId = 'other'
      if (reason === 'type') saved.meta!.libraryCard = { ...card, type: 'document' }
      if (reason === 'id') card.id = 'k2'
      if (reason === 'title') card.title = 'New'
      if (reason === 'arguments') action.meta!.arguments = '{}'
      if (reason === 'held') sent.meta!.held = true
      if (reason === 'error') saved.meta!.error = true
      if (reason === 'name') action.meta!.name = call.name = 'write_document'
      const between = reason === 'separated' ? [mk('event', 'system', 'boundary')] : []
      const out = buildMessages(sys, [request, action, saved, ...between, sent])
      expect(out.flatMap(m => m.toolCalls ?? [])).toHaveLength(2)
      expect(out.at(-1)?.content).toBe(sendResultText(sent))
    }
  )
})

describe('a long job does not erase the conversation before it', () => {
  const longTurn = (request: string, reply: string | null) => [
    mk('message', 'user', request),
    ...Array.from({ length: 30 }, (_, i) => [
      mk('thinking', 'assistant', 'passo ' + i),
      mk('tool-call', 'assistant', 'browser_click', { id: request + i, name: 'browser_click', arguments: '{}' }),
      mk('tool-result', 'system', 'pagina ' + i, { callId: request + i })
    ]).flat(),
    ...(reply ? [mk('send-message', 'assistant', reply, { message: { type: 'text', text: reply }, final: true })] : []),
    mk('event', 'system', '', { turnEnd: 'FINISHED' })
  ]

  it('keeps the request and the delivered reply when the steps no longer fit', () => {
    const msgs = buildMessages(sys, [...longTurn('Treno da Napoli a Milano', 'RV 9524 alle 08:20, 59,90 €'), mk('message', 'user', 'Prenota quello')])
    expect(msgs.map(m => unstamped(m.content))).toEqual([sys, 'Treno da Napoli a Milano', 'RV 9524 alle 08:20, 59,90 €', 'Prenota quello'])
  })

  it('keeps the request of a stopped job, and the digest of what came before', () => {
    const summary = mk('summary', 'system', 'Marta preferisce le 8', { coversUpTo: 0 })
    const msgs = buildMessages(sys, [summary, ...longTurn('Treno da Napoli a Milano', null), mk('message', 'user', 'Continua')])
    expect(msgs[1]!.content).toContain('Marta preferisce le 8')
    expect(msgs.slice(2).map(m => unstamped(m.content))).toEqual(['Treno da Napoli a Milano', 'Continua'])
  })

  it('adds whole turns, the most recent first, and never passes the limit', () => {
    const rows = [...longTurn('uno', 'fatto uno'), ...longTurn('due', 'fatto due'), mk('message', 'user', 'tre')]
    const two = buildMessages(sys, rows, undefined, { maxMessages: 4 }).slice(1)
    expect(two.map(m => unstamped(m.content))).toEqual(['due', 'fatto due', 'tre'])
    expect(buildMessages(sys, rows, undefined, { maxMessages: 1 }).slice(1).map(m => unstamped(m.content))).toEqual(['tre'])
  })
})
