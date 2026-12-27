// Fase 9 (punto 0) — test puri delle regole dei send_to_user nel turno:
// result con l'inizio del testo consegnato, dedup, tetto degli avanzamenti.
// Fase 10 (residuo 0c): tetto dei send consegnati per turno.
import { describe, expect, it } from 'vitest'
import {
  routineProgress, deliveredResultText, alreadyDeliveredResult, isDuplicateSend,
  isWorkTool, messageCapResult, previewOf, DELIVERED_PREVIEW_CHARS,
  turnCapResult, MAX_DELIVERED_PER_TURN, finalHeldAfterSpawn, earlierRoutineReports, earlierReportsBlock, routineSkippedSource } from '../turn-sends'

describe('previewOf / deliveredResultText (punto 0b)', () => {
  it('il result riporta l\'inizio del testo e dice di non ripeterlo', () => {
    expect(deliveredResultText('Routine "Riepilogo mattina" creata in pausa.'))
      .toBe('delivered to the user: "Routine "Riepilogo mattina" creata in pausa.". Do not repeat it.')
  })

  it('testi oltre 120 caratteri: preview troncata con ellissi', () => {
    const lungo = 'A'.repeat(300)
    const r = deliveredResultText(lungo)
    expect(r).toContain('"' + 'A'.repeat(DELIVERED_PREVIEW_CHARS) + '…"')
    expect(r.endsWith('. Do not repeat it.')).toBe(true)
  })

  it('preview esattamente 120 caratteri: nessuna ellissi', () => {
    expect(previewOf('B'.repeat(120))).toBe('B'.repeat(120))
    expect(previewOf('B'.repeat(121))).toBe('B'.repeat(120) + '…')
  })

  it('i ritorni a capo e le virgolette restano nel testo consegnato (il modello verifica che è arrivato intero)', () => {
    const testo = 'Riga uno\nriga due con "virgolette"'
    expect(deliveredResultText(testo)).toContain('Riga uno\nriga due con "virgolette"')
  })

  it('held: il result spiega la consegna rinviata dell\'outbox', () => {
    expect(deliveredResultText('notturno', { held: true }))
      .toBe('delivered to the user: "notturno" — delivery is deferred to the next delivery window or when the chat opens, unless urgent. Do not repeat it.')
  })
})

describe('isDuplicateSend (punto 0c)', () => {
  it('testo uguale a uno già consegnato è duplicato', () => {
    expect(isDuplicateSend(['Fatto, Fabio!'], 'Fatto, Fabio!')).toBe(true)
  })

  it('testo contenuto in uno già consegnato è duplicato (il caso del DB: ripetizione troncata)', () => {
    expect(isDuplicateSend(
      ['Routine "Riepilogo mattina" creata in pausa. Attivalo quando vuoi.'],
      'creata in pausa'
    )).toBe(true)
    expect(isDuplicateSend(
      ['Routine "Riepilogo mattina" creata in pausa. Attivalo quando vuoi.'],
      'Riepilogo mattina'
    )).toBe(true)
  })

  it('un testo che CONTIENE uno consegnato non è duplicato: aggiunge informazioni', () => {
    // il nuovo messaggio estende il precedente ("Riepilogo mattina" → il riepilogo
    // vero e proprio): la spec vieta solo l'uguale e il contenuto
    expect(isDuplicateSend(['Riepilogo mattina'], 'Riepilogo mattina pronto: 3 email, nulla di urgente.')).toBe(false)
  })

  it('testo nuovo non è duplicato; il confronto è trimmato e case-sensitive', () => {
    expect(isDuplicateSend(['Riepilogo mattina pronto.'], 'Ecco il riepilogo di oggi: tutto ok.')).toBe(false)
    expect(isDuplicateSend(['  Fatto.  '], 'Fatto.')).toBe(true)
    expect(isDuplicateSend(['Fatto.'], 'fatto.')).toBe(false)
  })

  it('testo vuoto mai duplicato', () => {
    expect(isDuplicateSend(['Fatto.'], '')).toBe(false)
    expect(isDuplicateSend(['Fatto.'], '   ')).toBe(false)
  })

  it('alreadyDeliveredResult cita l\'inizio del testo', () => {
    expect(alreadyDeliveredResult('Riepilogo mattina'))
      .toBe('already delivered to the user in this turn: "Riepilogo mattina". Do not repeat the same content.')
  })
})

describe('isWorkTool / messageCapResult (punto 0d)', () => {
  it('solo send_to_user e ask_user non sono lavoro', () => {
    expect(isWorkTool('send_to_user')).toBe(false)
    expect(isWorkTool('ask_user')).toBe(false)
    expect(isWorkTool('update_state')).toBe(true)
    expect(isWorkTool('run-command')).toBe(true)
    expect(isWorkTool('mcp__gmail__search')).toBe(true)
    expect(isWorkTool('send_to_agent')).toBe(true)
    expect(isWorkTool('draft_external')).toBe(true)
    expect(isWorkTool('create_task')).toBe(true)
  })

  it('il result del tetto spiega cosa fare (chiudere o fondere, non ripetere)', () => {
    const r = messageCapResult()
    expect(r).toContain('Not delivered')
    expect(r).toContain('Do not repeat')
    expect(r).toContain('merge it into a single message')
  })
})

describe('turnCapResult / MAX_DELIVERED_PER_TURN (fase 10, residuo 0c)', () => {
  it('il tetto del turno è 3 send consegnati', () => {
    expect(MAX_DELIVERED_PER_TURN).toBe(3)
  })

  it('il result del tetto dice che il testo è ragionamento e come procedere', () => {
    const r = turnCapResult()
    expect(r).toContain('Not delivered')
    expect(r).toContain('reasoning')
    expect(r).toContain('3 messages')
    expect(r).not.toContain('Do not repeat the same content')
  })
})

// ---- fase eval-deboli (D3): un turno che lancia subagenti consegna al massimo UN messaggio ----

describe('fase eval-deboli (D3): finalHeldAfterSpawn — il finale dopo una spawn e una consegna si trattiene', () => {
  it('spawn RIUSCITA + un messaggio già consegnato → il finale si trattiene', () => {
    expect(finalHeldAfterSpawn({ spawnedThisTurn: true, deliveredThisTurn: true })).toBe(true)
  })

  it('spawn senza messaggi consegnati → il finale si consegna (il turno non sarebbe muto)', () => {
    expect(finalHeldAfterSpawn({ spawnedThisTurn: true, deliveredThisTurn: false })).toBe(false)
  })

  it('nessuna spawn → invariato: il testo finale si consegna come sempre', () => {
    expect(finalHeldAfterSpawn({ spawnedThisTurn: false, deliveredThisTurn: true })).toBe(false)
    expect(finalHeldAfterSpawn({ spawnedThisTurn: false, deliveredThisTurn: false })).toBe(false)
  })
})

describe('routineProgress on a scoped transcript', () => {
  const opening = { agentId: 'alfa', createdAt: 1, id: 1, kind: 'message', role: 'user', content: 'check',
    meta: { initiator: 'ROUTINE', routineTitle: 'Release' } } as const
  const sent = { ...opening, id: 2, kind: 'send-message', role: 'assistant', content: 'short',
    meta: { call: { name: 'message_user', arguments: '{"urgent":true}' }, message: { type: 'text', text: 'short' } } } as const
  const call = { ...sent, id: 3, kind: 'tool-call', meta: { name: 'read', id: 'tool' } } as const
  const result = { ...opening, id: 4, kind: 'tool-result', role: 'system', meta: { callId: 'tool' } } as const
  const expected = { texts: ['short'], urgentUsed: false, sendsSinceWork: 1 }

  it('uses the saved payload and stops at the next request or terminal', () => {
    const next = { ...opening, id: 5 }
    const terminal = { ...result, id: 5, kind: 'event', meta: { turnEnd: 'FINISHED' } } as const
    for (const boundary of [next, terminal]) {
      expect(routineProgress([opening, sent, boundary, { ...sent, id: 6 }], 1, 'Release')).toEqual(expected)
    }
    expect(routineProgress([opening, sent, next], 5, 'Release')).toEqual({ texts: [], urgentUsed: false, sendsSinceWork: 0 })
    expect(routineProgress([opening, sent], 1, 'Other')).toBeUndefined()
  })

  it('keeps linked revisions and excludes other cards, finals and delegations', () => {
    const excluded = [{ final: true }, { agentSend: true }, { groupChain: {} }, { message: { type: 'draft' } }]
    expect(routineProgress([opening, { ...opening, id: 2, meta: { revisionOf: 1 } }, { ...sent, id: 3 },
      ...excluded.map((extra, i) => ({ ...sent, id: 4 + i, meta: { ...sent.meta, ...extra } }))
    ], 1, 'Release')).toEqual(expected)
  })

  it('requires a matching result and ignores a refused activation', () => {
    const rows = [opening, sent, call]
    expect(routineProgress(rows, 1, 'Release')).toEqual(expected)
    for (const extra of [{ error: true }, { activatedGroups: ['files'] }, { callId: 'other' }]) {
      expect(routineProgress([...rows, { ...result, meta: { ...result.meta, ...extra } }], 1, 'Release')).toEqual(expected)
    }
    expect(routineProgress([...rows, result], 1, 'Release')).toEqual({ ...expected, sendsSinceWork: 0 })
  })
})

describe('earlier reports of a routine', () => {
  type E = import('../../../shared/types').TranscriptEntry
  let id = 0
  const entry = (kind: string, content: string, meta: object = {}, role = 'assistant') =>
    ({ id: ++id, agentId: 'a', kind, role, content, meta, createdAt: Date.UTC(2026, 11, 7 + id) }) as unknown as E
  const opening = (title: string) => entry('message', '[recurring routine]', { initiator: 'ROUTINE', routineTitle: title }, 'user')
  const said = (text: string, meta: object = {}) => entry('send-message', text, { message: { type: 'text', text }, ...meta })
  const end = () => entry('event', 'Fine', { turnEnd: 'FINISHED' })

  it('collects the reports of that routine only, oldest first', () => {
    const list = [
      opening('Usato'), said('uno'), end(), opening('Altro'), said('di un altro'), end(),
      opening('Usato'), end(), said('fuori dal turno'),
      ...['due', 'tre', 'quattro'].flatMap(t => [opening('Usato'), said(t, { contaminated: true }), end()]), opening('Usato')
    ]
    const r = earlierRoutineReports(list, list.at(-1)!.id, 'Usato')
    expect(r.reports.map(x => x.text)).toEqual(['uno', 'due', 'tre', 'quattro'])
    expect(r.contaminated).toBe(true)
  })
  it('trusts a report only when it is marked clean', () => {
    const of = (meta: object) => { const list = [opening('Usato'), said('uno', meta), end(), opening('Usato')]; return earlierRoutineReports(list, list.at(-1)!.id, 'Usato').contaminated }
    expect([of({ contaminated: false }), of({ contaminated: true }), of({})]).toEqual([false, true, true])
  })
  it('keeps what the bot said while creating the routine apart from its reports until one run has finished', () => {
    const setup = [entry('message', 'ogni lunedì', {}, 'user'), entry('event', 'Routine creata', { automation: { action: 'create', id: 1, name: 'Usato' } }),
      said('Routine attiva. Punto di partenza: 98 €'), end()]
    const of = (...runs: E[]) => { const list = [...setup, ...runs, opening('Usato')], r = earlierRoutineReports(list, list.at(-1)!.id, 'Usato'); return [r.reports.map(x => x.text), r.setup.map(x => x.text), r.contaminated] }
    const start = 'Routine attiva. Punto di partenza: 98 €'
    expect(of()).toEqual([[], [start], true])
    // A run that broke off told nothing; one that chose silence was compared with the starting point.
    expect(of(opening('Usato'), entry('event', 'Errore', { turnEnd: 'ERROR' }))).toEqual([[], [start], true])
    expect(of(opening('Usato'), end())).toEqual([[start], [], true])
    expect(of(opening('Usato'), said('97 €'), end())).toEqual([[start, '97 €'], [], true])
  })
  // Stop between the two leaves the setup message in a turn that only activates the routine.
  it('counts what the bot said while activating the routine when Stop had cut the turn that created it', () => {
    const did = (action: string, name = 'Usato') => entry('event', 'Routine', { automation: { action, id: 1, name } })
    const setup = (name = 'Usato') => [entry('message', 'ogni lunedì', {}, 'user'), did('create'), entry('event', 'Turno interrotto', { turnEnd: 'STOPPED' }),
      entry('message', 'Continua', {}, 'user'), did('resume', name), said('Attiva. A102, 98 €'), end()]
    const of = (list: E[]) => { const all = [...list, opening('Usato')], r = earlierRoutineReports(all, all.at(-1)!.id, 'Usato'); return [r.reports.map(x => x.text), r.setup.map(x => x.text)] }
    expect(of(setup())).toEqual([[], ['Attiva. A102, 98 €']])
    expect(of([...setup(), opening('Usato'), end()])).toEqual([['Attiva. A102, 98 €'], []])
    expect(of(setup('Altro'))).toEqual([[], []])
    // Once a run has finished, switching the routine back on is not a report.
    expect(of([...setup(), opening('Usato'), end(), entry('message', 'riattivala', {}, 'user'), did('resume'), said('Riattivata.'), end()])).toEqual([['Attiva. A102, 98 €'], []])
  })
  it('notices a run that read no source although an earlier one did', () => {
    const used = (name: string, meta: object = {}) => { const c = 'c' + id; return [entry('tool-call', name, { id: c, name }), entry('tool-result', 'ok', { callId: c, ...meta }, 'system')] }
    const skipped = (before: () => E[], now: () => E[]) => { const past = [opening('Usato'), ...before(), end()], o = opening('Usato'); return routineSkippedSource([...past, o, ...now()], o.id, 'Usato') }
    const none = () => [], did = (name: string, meta = {}) => () => used(name, meta)
    expect(skipped(did('browser_open'), none)).toBe(true)
    expect(skipped(did('web_fetch'), did('recall_memory'))).toBe(true)
    expect(skipped(did('web_fetch'), did('web_fetch', { error: true }))).toBe(false)
    expect(skipped(did('web_fetch'), did('browser_open'))).toBe(false)
    // Writing something down or closing the page is not reading it.
    for (const name of ['browser_close', 'write_document', 'write-file', 'update_memory']) expect(skipped(did('browser_open'), did(name))).toBe(true)
    // A plain reminder never needed one.
    expect(skipped(did('update_memory'), none)).toBe(false)
    expect(skipped(none, none)).toBe(false)
    const past = [opening('Usato'), ...used('web_fetch'), end()], other = opening('Altro')
    expect(routineSkippedSource([...past, other], other.id, 'Altro')).toBe(false)
  })
  it('keeps long reports short', () => {
    const list = [opening('Usato'), said('x'.repeat(9000)), end(), opening('Usato')]
    const text = earlierRoutineReports(list, list.at(-1)!.id, 'Usato').reports[0]!.text
    expect(text.length).toBeLessThan(6100)
    expect(text).toMatch(/not shown\]$/)
  })
  // Without the first report everything it listed would be told again as new.
  it('never drops the starting picture, and says how many reports are missing after it', () => {
    const news = Array.from({ length: 40 }, (_, i) => `novità ${i} ` + 'x'.repeat(990))
    const list = [...['partenza', ...news].flatMap(t => [opening('Usato'), said(t), end()]), opening('Usato')]
    const { reports } = earlierRoutineReports(list, list.at(-1)!.id, 'Usato')
    expect(reports[0]!.text).toBe('partenza')
    expect(reports.at(-1)!.text).toBe(news.at(-1))
    expect(reports[1]!.leftOut).toBe(41 - reports.length)
    expect(reports.reduce((n, x) => n + x.text.length, 0)).toBeLessThanOrEqual(12_000)
    expect(earlierReportsBlock(reports)).toContain(`${41 - reports.length} reports between`)
    expect(earlierReportsBlock([{ at: 0, text: 'partenza' }])).not.toContain('not shown')
  })
})
