// Test della compaction della history (fase 4): soglia 70% del budget,
// summary che SOSTITUISCE i turni coperti in buildMessages (coppie tool
// intatte nel suffix), fallback quando la chiamata di riassunto fallisce.
// La decisione è pura; l'orchestrazione usa store reale su dir temporanea e
// LLM finto iniettato.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { join } from 'node:path'
import type { TranscriptEntry } from '../../../shared/types'

const { setDataDir, dataDir, appendEntry, getEntries } = await import('../../store/db')
const { estimateHistoryTokens, planCompaction, entriesToDigest, maybeCompactHistory, DEFAULT_CONTEXT_TOKENS, COMPACT_THRESHOLD } = await import('../compaction')
const { buildMessages } = await import('../history')

let root: string
beforeAll(() => {
  root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-compact-test-'))
  setDataDir(root)
  dataDir()
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const AGENT = 'agent_c'

/** Entry minima con l'id esplicito (il mock/scenario costruisce transcript sintetici). */
function e(id: number, kind: TranscriptEntry['kind'], role: TranscriptEntry['role'], content: string, meta: Record<string, unknown> = {}): TranscriptEntry {
  return { id, agentId: AGENT, kind, role, content, meta, createdAt: id }
}

/** Due turni con tool call nel primo: user → tool-call → tool-result → … → user corrente. */
function twoTurns(firstLen: number, secondLen: number): TranscriptEntry[] {
  return [
    e(1, 'message', 'user', 'primo turno ' + 'x'.repeat(firstLen)),
    e(2, 'tool-call', 'assistant', 'run-command', { id: 'c1', name: 'run-command', arguments: '{}' }),
    e(3, 'tool-result', 'system', 'ok '.repeat(10)),
    e(4, 'thinking', 'assistant', 'fatto'),
    e(5, 'message', 'user', 'secondo turno ' + 'y'.repeat(secondLen))
  ]
}

describe('stima e soglia (pure)', () => {
  it('stima caratteri/4', () => {
    expect(estimateHistoryTokens([e(1, 'message', 'user', 'a'.repeat(400))])).toBe(100)
  })

  it('sotto il 70% del budget: nessun piano', () => {
    // 40 caratteri = 10 token, ben sotto 32k
    expect(planCompaction(twoTurns(0, 0), DEFAULT_CONTEXT_TOKENS)).toBeNull()
  })

  it('sopra soglia: riassume il primo turno, coversUpTo a confine di turno (prima dell\'ultimo user)', () => {
    const entries = [
      e(1, 'message', 'user', 'primo turno'),
      e(2, 'tool-call', 'assistant', 'run-command', { id: 'c1', name: 'run-command', arguments: '{}' }),
      e(3, 'tool-result', 'system', 'ok '.repeat(10)),
      e(4, 'thinking', 'assistant', 'p'.repeat(200)), // massa del primo turno
      e(5, 'message', 'user', 'secondo turno')
    ]
    // 265 caratteri ≈ 67 token: budget 50 → soglia 35. Dopo il confine 3 il
    // resto sarebbe ancora 54 token (>35), dopo il 4 sono 4 (≤35): serve tutto
    // il primo turno nel riepilogo
    const plan = planCompaction(entries, 50)!
    expect(plan).not.toBeNull()
    expect(plan.coversUpTo).toBe(4) // fine del primo turno (entry 1-4), l'user corrente (5) mai
    expect(plan.covered.map((x) => x.id)).toEqual([1, 2, 3, 4])
  })

  it('un solo turno: niente da riassumere (null), comunque grande', () => {
    const one = [e(1, 'message', 'user', 'x'.repeat(10_000))]
    expect(planCompaction(one, 30)).toBeNull()
  })
})

describe('buildMessages con summary: i turni coperti spariscono, il suffix resta intero', () => {
  it('il summary sostituisce le entry con id <= coversUpTo; coppie tool del suffix intatte', () => {
    const entries = [
      ...twoTurns(0, 0),
      e(6, 'summary', 'system', 'Riepilogo: l\'utente ha chiesto X, deciso Y.', { coversUpTo: 4 }),
      e(7, 'message', 'user', 'e adesso?')
    ]
    const msgs = buildMessages('SEI UN BOT', entries)
    expect(msgs[0]).toEqual({ role: 'system', content: 'SEI UN BOT' })
    const bodies = msgs.map((m) => m.content)
    // il summary c'è, i turni coperti no
    expect(bodies.some((c) => c.includes('Riepilogo: l\'utente ha chiesto X'))).toBe(true)
    expect(bodies.some((c) => c.includes('primo turno'))).toBe(false)
    // il turno corrente e il messaggio precedente (id 5 > 4) restano
    expect(bodies.some((c) => c.includes('secondo turno'))).toBe(true)
    expect(bodies.some((c) => c.includes('e adesso?'))).toBe(true)
    // niente result orfano nel suffix (repairToolPairs non deve aver tolto nulla)
    const toolMsgs = msgs.filter((m) => m.role === 'tool')
    for (const t of toolMsgs) {
      const hasCall = msgs.some((m) => m.role === 'assistant' && m.toolCalls?.some((tc) => tc.id === t.toolCallId))
      expect(hasCall).toBe(true)
    }
  })
})

describe('orchestrazione maybeCompactHistory (store reale, LLM finto)', () => {
  it('history sotto soglia: nessuna chiamata LLM, nessuna entry', async () => {
    appendEntry({ agentId: AGENT, kind: 'message', role: 'user', content: 'ciao' })
    let calls = 0
    const done = await maybeCompactHistory(AGENT, 'prov', 'm1', async () => { calls++; return 'riepilogo' }, () => undefined)
    expect(done).toBe(false)
    expect(calls).toBe(0)
    expect(getEntries(AGENT).some((x) => x.kind === 'summary')).toBe(false)
  })

  it('history sopra soglia: chiama il riassunto e appende l\'entry summary con coversUpTo', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m1': 1000 }) // soglia 700 token
    const agent = 'agent_big'
    // primo turno enorme (messaggio da 4000 caratteri = 1000 token), poi il messaggio corrente
    appendEntry({ agentId: agent, kind: 'message', role: 'user', content: 'x'.repeat(4000) })
    appendEntry({ agentId: agent, kind: 'tool-call', role: 'assistant', content: 'run-command', meta: { id: 'k1', name: 'run-command', arguments: '{}' } })
    appendEntry({ agentId: agent, kind: 'tool-result', role: 'system', content: 'output'.repeat(50) })
    const lastUser = appendEntry({ agentId: agent, kind: 'message', role: 'user', content: 'e ora?' })
    const digests: string[] = []
    const done = await maybeCompactHistory(agent, 'prov', 'm1', async (d) => {
      digests.push(d)
      return 'FATTI: … DECISIONI: …'
    }, () => undefined)
    expect(done).toBe(true)
    // il digest contiene il primo turno, non il messaggio corrente
    expect(digests[0]).toContain('x'.repeat(100))
    expect(digests[0]).not.toContain('e ora?')
    const summary = getEntries(agent).find((x) => x.kind === 'summary')!
    expect(summary.content).toBe('FATTI: … DECISIONI: …')
    expect(summary.meta?.coversUpTo).toBeLessThan(lastUser.id)
    // buildMessages ora usa il summary: il testo enorme non c'è più
    const msgs = buildMessages('S', getEntries(agent))
    expect(msgs.some((m) => m.content.includes('FATTI: … DECISIONI: …'))).toBe(true)
    expect(msgs.some((m) => m.content.includes('x'.repeat(50)))).toBe(false)
  })

  it('budget configurabile per provider/modello (contextBudgetTokens)', async () => {
    const { setSetting } = await import('../../store/db')
    const agent = 'agent_cfg'
    setSetting('contextBudgetTokens', { 'prov/m1': 1_000_000 }) // budget enorme: mai sopra soglia
    appendEntry({ agentId: agent, kind: 'message', role: 'user', content: 'x'.repeat(4000) })
    appendEntry({ agentId: agent, kind: 'message', role: 'user', content: 'secondo' })
    const done = await maybeCompactHistory(agent, 'prov', 'm1', async () => 'riepilogo', () => undefined)
    expect(done).toBe(false)
    setSetting('contextBudgetTokens', {})
  })

  it('LLM del riassunto che fallisce: NESSUNA entry summary, il turno può proseguire (fallback)', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m1': 1000 })
    const agent = 'agent_fail'
    appendEntry({ agentId: agent, kind: 'message', role: 'user', content: 'x'.repeat(4000) })
    appendEntry({ agentId: agent, kind: 'message', role: 'user', content: 'vai' })
    const done = await maybeCompactHistory(agent, 'prov', 'm1', async () => { throw new Error('boom') }, () => undefined)
    expect(done).toBe(false)
    expect(getEntries(agent).some((x) => x.kind === 'summary')).toBe(false)
    // buildMessages funziona lo stesso (taglio a confine di turno per numero)
    const msgs = buildMessages('S', getEntries(agent))
    expect(msgs.length).toBeGreaterThan(1)
    setSetting('contextBudgetTokens', {})
  })
})

// ---- D5 (fase deleghe): compattazione INCREMENTALE con isteresi ----
// Il difetto del 22/11: 36 compattazioni, ~895k token in input (il 20% del
// giorno), 4–6 s prima di ogni risposta — getEntries passava a
// planCompaction TUTTA la storia (le entry già coperte dall'ultimo summary
// comprese), superata la soglia si restava sopra per sempre e il digest
// riassumeva da capo tutto il prefisso, riassunti vecchi inclusi.

describe('D5: sopra soglia una volta, sotto per un pezzo (isteresi 70% → 45%)', () => {
  it('una storia di 600 entry con un summary che copre le prime 550 e il resto SOTTO soglia → NESSUNA compattazione (oggi ne parte una)', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m5': 32_000 })
    const agent = 'agent_d5_stabile'
    // 550 entry coperte dal summary (testi LUNGHI: senza il summary la storia
    // sarebbe ben oltre il 70% del budget)…
    for (let i = 0; i < 550; i++) {
      appendEntry({ agentId: agent, kind: i % 2 ? 'message' : 'tool-result', role: i % 2 ? 'user' : 'system', content: 'vecchia entry '.padEnd(400, 'x') })
    }
    const all = getEntries(agent)
    const { appendEntry: _a } = await import('../../store/db')
    _a({ agentId: agent, kind: 'summary', role: 'system', content: 'Riepilogo: fatto tutto fino a qui.', meta: { coversUpTo: all[all.length - 1]!.id } })
    // …e 50 entry nuove PICCOLE: quello che il modello vede è sotto soglia
    for (let i = 0; i < 50; i++) {
      appendEntry({ agentId: agent, kind: 'message', role: i % 2 ? 'user' : 'assistant', content: 'nuova breve' })
    }
    let calls = 0
    const done = await maybeCompactHistory(agent, 'prov', 'm5', async () => { calls++; return 'nuovo riepilogo' }, () => undefined)
    expect(done).toBe(false)
    expect(calls).toBe(0)
    expect(getEntries(agent).filter((e) => e.kind === 'summary')).toHaveLength(1)
  })

  it('20 turni simulati sopra soglia: al massimo 2 compattazioni in tutto (oggi una per turno)', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m5': 4_000 }) // soglia 2800, target 1800
    const agent = 'agent_d5_turni'
    // partenza sopra soglia: turni da ~62 token (un confine utente per turno)
    for (let t = 0; t < 60; t++) {
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `turno ${t} ` + 'a'.repeat(120) })
      appendEntry({ agentId: agent, kind: 'message', role: 'assistant', content: 'risposta ' + 'b'.repeat(120) })
    }
    let calls = 0
    const digests: string[] = []
    const compact = (): Promise<boolean> =>
      maybeCompactHistory(agent, 'prov', 'm5', async (d) => {
        calls++
        digests.push(d)
        return 'RIEPILOGO: i fatti principali finora. '.repeat(5)
      }, () => undefined)
    await compact() // la prima (la storia è sopra soglia)
    expect(calls).toBe(1)
    // 20 turni simulati: ogni turno aggiunge ~62 token (due entry da 125
    // caratteri) e chiama la compattazione come farebbe il loop
    for (let t = 0; t < 20; t++) {
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `dopo ${t} ` + 'c'.repeat(120) })
      appendEntry({ agentId: agent, kind: 'message', role: 'assistant', content: 'risposta ' + 'd'.repeat(120) })
      await compact()
    }
    // ISTERESI: il confine riporta il resto sotto il 45% → servono ~8 turni
    // per risedere la soglia: in 20 turni AL MASSINO 2 compattazioni
    expect(calls).toBeLessThanOrEqual(2)
    expect(calls).toBeGreaterThanOrEqual(1)
  })

  it('il digest della SECONDA compattazione contiene il riassunto precedente e SOLO le entry nuove', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m5': 2_000 })
    const agent = 'agent_d5_increm'
    for (let t = 0; t < 40; t++) {
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `prima-fase-${t} ` + 'a'.repeat(120) })
      appendEntry({ agentId: agent, kind: 'message', role: 'assistant', content: 'risposta ' + 'b'.repeat(120) })
    }
    const digests: string[] = []
    const compact = (out: string) => maybeCompactHistory(agent, 'prov', 'm5', async (d) => { digests.push(d); return out }, () => undefined)
    await compact('PRIMO RIEPILOGO: fatti A.')
    const firstSummary = getEntries(agent).findLast((e) => e.kind === 'summary')!
    const covers1 = firstSummary.meta!.coversUpTo as number
    // altre entry fin sopra soglia
    for (let t = 0; t < 30; t++) {
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `seconda-fase-${t} ` + 'e'.repeat(120) })
      appendEntry({ agentId: agent, kind: 'message', role: 'assistant', content: 'risposta ' + 'f'.repeat(120) })
    }
    await compact('SECONDO RIEPILOGO: fatti A e B.')
    expect(digests).toHaveLength(2)
    const second = digests[1]!
    // il riassunto precedente c'è, INTERO
    expect(second).toContain('PRIMO RIEPILOGO: fatti A.')
    // e nessuna entry GIÀ COPERTA rientra nel digest (i marker della prima
    // fase non ci sono: solo il nuovo)
    expect(second).not.toContain('prima-fase-3 ') // le prime (coperte dal primo summary) non rientrano
    expect(second).toContain('seconda-fase-0')
    const entries = getEntries(agent)
    expect(entries.filter((e) => e.kind === 'message' && e.id <= covers1).length).toBeGreaterThan(0) // sanity: nel DB restano
  })

  it('il tetto del digest (50% del budget) è rispettato, col riassunto precedente INTATTO', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m5': 2_000 }) // tetto digest: 1000 token ≈ 4000 caratteri
    const agent = 'agent_d5_cap'
    for (let t = 0; t < 60; t++) {
      appendEntry({ agentId: agent, kind: 'tool-result', role: 'system', content: 'OUTPUT LUNGHISSIMO '.repeat(120) }) // ~2,5k caratteri l'uno
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `turno ${t} ` + 'a'.repeat(80) })
    }
    let digest = ''
    await maybeCompactHistory(agent, 'prov', 'm5', async (d) => { digest = d; return 'RIEPILOGO.' }, () => undefined)
    expect(digest.length).toBeLessThanOrEqual(4_000 + 200) // il tetto (con un piccolo margine di riga)
    // la storia risale sopra soglia: la SECONDA compattazione riceve il
    // riassunto precedente INTERO nel digest (mai tagliato dal tetto)
    for (let t = 0; t < 30; t++) {
      appendEntry({ agentId: agent, kind: 'tool-result', role: 'system', content: 'OUTPUT NUOVO '.repeat(120) })
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `dopo ${t} ` + 'a'.repeat(80) })
    }
    const second = await maybeCompactHistory(agent, 'prov', 'm5', async (d) => { digest = d; return 'SECONDO.' }, () => undefined)
    expect(second).toBe(true)
    expect(digest.length).toBeLessThanOrEqual(4_000 + 200)
    // al secondo giro il riassunto precedente resta INTERO nel digest
    expect(digest).toContain('RIEPILOGO.')
  })

  it('un fallimento della compattazione scrive UNA riga di log con la categoria (mai testo del modello) e il turno prosegue', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m5': 2_000 })
    const agent = 'agent_d5_fail'
    for (let t = 0; t < 40; t++) {
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `turno ${t} ` + 'a'.repeat(120) })
      appendEntry({ agentId: agent, kind: 'message', role: 'assistant', content: 'risposta ' + 'b'.repeat(120) })
    }
    const logs: string[] = []
    const orig = console.log
    console.log = (...a: unknown[]) => { logs.push(a.join(' ')) }
    try {
      const done = await maybeCompactHistory(agent, 'prov', 'm5', async () => { throw new Error('boom dal provider') }, () => undefined)
      expect(done).toBe(false)
    } finally {
      console.log = orig
    }
    expect(logs.some((l) => l.includes('[compaction]'))).toBe(true)
    expect(logs.some((l) => l.includes('boom dal provider'))).toBe(false)
    expect(getEntries(agent).filter((e) => e.kind === 'summary')).toHaveLength(0)
  })

  it('MISURA (REPORT): 50 turni simulati — chiamate di compattazione e token dei digest', async () => {
    const { setSetting } = await import('../../store/db')
    setSetting('contextBudgetTokens', { 'prov/m5': 2_000 })
    const agent = 'agent_d5_misura'
    let calls = 0
    let digestTokens = 0
    const compact = () => maybeCompactHistory(agent, 'prov', 'm5', async (d) => {
      calls++
      digestTokens += Math.ceil(d.length / 4)
      return 'RIEPILOGO: fatti principali.'
    }, () => undefined)
    for (let t = 0; t < 50; t++) {
      appendEntry({ agentId: agent, kind: 'message', role: 'user', content: `turno ${t} ` + 'a'.repeat(120) })
      appendEntry({ agentId: agent, kind: 'message', role: 'assistant', content: 'risposta ' + 'b'.repeat(120) })
      appendEntry({ agentId: agent, kind: 'tool-result', role: 'system', content: 'output ' + 'o'.repeat(200) })
      await compact()
    }
    // PRIMA (stessa simulazione, codice di ieri): 38 compattazioni e 100.219
    // token di digest — una per turno, il prefisso riassunto da capo ogni
    // volta. Il confronto finisce nel REPORT.
    console.log(`[D5 misura] 50 turni simulati (budget 2k token): ${calls} compattazioni, ${digestTokens} token di digest in totale (prima: 38 / 100.219)`)
    expect(calls).toBeLessThanOrEqual(12)
  }, 60_000)
})

describe('entriesToDigest (pure)', () => {
  it('turni in forma leggibile, notice/event esclusi, contenuti lunghi troncati', () => {
    const digest = entriesToDigest([
      e(1, 'message', 'user', 'domanda'),
      e(2, 'tool-call', 'assistant', 'run-command', { id: 'c', name: 'run-command', arguments: '{"command":"ls"}' }),
      e(3, 'tool-result', 'system', 'risultato'),
      e(4, 'send-message', 'assistant', 'BOT disse questo', { message: { type: 'text', text: 'BOT disse questo' } }),
      e(5, 'notice', 'system', 'nota interna'),
      e(6, 'event', 'system', 'Turno completato', { turnEnd: 'FINISHED' }),
      e(7, 'message', 'user', 'z'.repeat(5000))
    ])
    // fase 18a (E0): etichette inglesi — le legge il modello, con le vecchie
    // italiane la compaction tendeva a riassumere in italiano
    expect(digest).toContain('USER: domanda')
    expect(digest).toContain('TOOL run-command')
    expect(digest).toContain('RESULT: risultato')
    expect(digest).toContain('BOT→USER: BOT disse questo')
    expect(digest).not.toContain('UTENTE')
    expect(digest).not.toContain('ASSISTENTE')
    expect(digest).not.toContain('nota interna')
    expect(digest).not.toContain('Turno completato')
    expect(digest.includes('…')).toBe(true) // troncato
  })
})

it.each(['length', 'no terminal', 'error', 'toolUse', 'tool and stop', 'stop'])(
  'only advances the summary after complete text (%s)', async mode => {
    const { db, setSetting } = await import('../../store/db')
    const { piCacheEntryFor } = await import('../llm-pi')
    const { summarizeWithLlm } = await import('../compaction')
    const { effectiveEntries } = await import('../history')
    const agentId = 'compact-' + mode
    const provider = { id: 'fixture', kind: 'openai-compatible' as const, name: 'Offline', enabled: true,
      baseUrl: 'http://127.0.0.1:9', apiKey: 'fixture' }
    const model = 'test'
    const stream = vi.spyOn(piCacheEntryFor(provider).models, 'streamSimple').mockImplementation((async function* () {
      yield { type: 'text_delta', delta: 'Proposta Alfa' }
      if (mode === 'no terminal') return
      if (mode === 'error') throw Error('interrupted')
      if (mode === 'tool and stop') yield { type: 'toolcall_end', contentIndex: 0,
        toolCall: { id: 'x', name: 'pass', arguments: {} } }
      yield { type: 'done', reason: mode === 'tool and stop' ? 'stop' : mode, message: { usage: {
        input: 55, output: 4, cacheRead: 0, cacheWrite: 0, cost: { total: 0 }
      } } }
    }) as never)
    try {
      setSetting('contextBudgetTokens', { 'fixture/test': 1000 })
      const prior = appendEntry({ agentId, kind: 'summary', role: 'system', content: 'Previous', meta: { coversUpTo: 0 } })
      const user = appendEntry({ agentId, kind: 'message', role: 'user', content: 'Keep invoice 73. ' + 'x'.repeat(5000) })
      const current = appendEntry({ agentId, kind: 'message', role: 'user', content: 'Continue.' })
      const emit = vi.fn()
      const done = await maybeCompactHistory(agentId, provider.id, model,
        digest => summarizeWithLlm(provider, model, digest, text => text, agentId), emit)
      expect(stream).toHaveBeenCalledOnce()
      expect(done).toBe(mode === 'stop')
      expect(emit).toHaveBeenCalledTimes(done ? 1 : 0)
      const all = getEntries(agentId)
      expect(all.filter(e => e.kind === 'summary')).toHaveLength(done ? 2 : 1)
      const visible = effectiveEntries(all)
      expect(visible.map(e => e.id)).toEqual(done ? [all.at(-1)!.id, current.id] : [prior.id, user.id, current.id])
      if (mode !== 'no terminal' && mode !== 'error') {
        expect(db().prepare("SELECT input, output FROM model_usage WHERE agent_id=? AND source='compaction'").all(agentId))
          .toEqual([{ input: 55, output: 4 }])
      }
    } finally {
      stream.mockRestore()
      setSetting('contextBudgetTokens', {})
    }
  }
)

it.each(['ignored', 'disconnected'])('reports durable compaction when the write or notification fails (%s)', async mode => {
  const { db, setSetting } = await import('../../store/db')
  const agentId = 'compact-' + mode
  setSetting('contextBudgetTokens', { 'fixture/test': 1000 })
  appendEntry({ agentId, kind: 'message', role: 'user', content: 'x'.repeat(5000) })
  appendEntry({ agentId, kind: 'message', role: 'user', content: 'Continue.' })
  if (mode === 'ignored') db().exec("CREATE TEMP TRIGGER ignore_summary BEFORE INSERT ON entries WHEN NEW.kind='summary' BEGIN SELECT RAISE(IGNORE); END")
  const emit = vi.fn(() => { if (mode === 'disconnected') throw Error('disconnected') })
  try {
    const done = await maybeCompactHistory(agentId, 'fixture', 'test', async () => 'Complete', emit)
    const saved = getEntries(agentId).filter(e => e.kind === 'summary')
    expect(saved).toHaveLength(mode === 'ignored' ? 0 : 1)
    expect(done).toBe(mode === 'disconnected')
    expect(emit).toHaveBeenCalledTimes(saved.length)
    if (done) expect(emit).toHaveBeenCalledWith({ type: 'entries', agentId, entries: saved })
  } finally {
    db().exec('DROP TRIGGER IF EXISTS ignore_summary')
    setSetting('contextBudgetTokens', {})
  }
})

it('places the newest summary before the live request and its images, including on the next compaction', async () => {
  const { effectiveEntries } = await import('../history')
  const rows = [
    e(1, 'message', 'user', 'initial'),
    e(2, 'message', 'user', 'second'),
    e(3, 'summary', 'system', 'first digest', { coversUpTo: 1 }),
    e(4, 'message', 'user', 'current'),
    e(5, 'summary', 'system', 'next digest', { coversUpTo: 2 })
  ]
  expect(effectiveEntries(rows).map(row => row.id)).toEqual([5, 4])
  const messages = buildMessages('S', rows, ['image'])
  expect(messages[1]!.content).toContain('next digest')
  expect(messages[1]!.images).toBeUndefined()
  expect(messages.at(-1)!.content).toContain('current')
  expect(messages.at(-1)!.images).toEqual(['image'])
  expect(buildMessages('S', rows, ['image'], { maxMessages: 1 }).at(-1)!.content).toContain('current')
  expect(rows.map(row => row.id)).toEqual([1, 2, 3, 4, 5])
})

it('does not count the previous summary as a recent turn when choosing a cut', () => {
  const rows = [
    e(4, 'summary', 'system', 's'.repeat(2400), { coversUpTo: 1 }),
    e(2, 'message', 'user', 'x'.repeat(1600)),
    e(3, 'message', 'user', 'keep this turn'),
    e(5, 'message', 'user', 'current')
  ]
  expect(planCompaction(rows, 1000)?.coversUpTo).toBe(2)
})

it.each(['internal', 'work root', 'queued', 'terminal', 'unrelated', 'different scope'])(
  'keeps in-turn corrections with their opening (%s)', mode => {
    const rows = [
      e(1, 'message', 'user', 'older'),
      e(2, 'message', 'user', 'request ' + 'x'.repeat(5000), { work: { root: 1 } })
    ]
    if (mode === 'terminal') rows.push(e(3, 'event', 'system', '', { turnEnd: 'FINISHED' }))
    const revisionOf = mode === 'work root' ? 1 : mode === 'unrelated' ? 77 : 2
    rows.push(e(4, 'message', 'user', 'change', {
      revisionOf, ...(mode === 'queued' ? { queueJobId: 7 } : {}), ...(mode === 'different scope' ? { taskId: 7 } : {})
    }))
    if (mode === 'internal' || mode === 'work root') rows.push(e(5, 'message', 'user', 'change again', { revisionOf }))
    const cut = planCompaction(rows, 1000)
    if (mode === 'internal' || mode === 'work root') expect(cut).toBeNull()
    else expect(cut?.coversUpTo).toBe(mode === 'terminal' ? 3 : 2)
  }
)

it('keeps the opening image off a later correction and skips incomplete older turns', () => {
  const rows = [
    e(1, 'message', 'user', 'request'),
    e(2, 'message', 'user', 'correction', { revisionOf: 1 }),
    e(3, 'message', 'assistant', 'reply'),
    e(4, 'message', 'user', 'next request')
  ]
  const live = buildMessages('S', rows.slice(0, 2), ['image'])
  expect(live[1]!.images).toEqual(['image'])
  expect(live[2]!.images).toBeUndefined()
  const tiny = buildMessages('S', rows.slice(0, 2), ['image'], { maxMessages: 1 })
  expect(tiny).toHaveLength(2)
  expect(tiny[1]!.images).toBeUndefined()
  const trimmed = buildMessages('S', rows, undefined, { maxMessages: 3 })
  expect(trimmed).toHaveLength(2)
  expect(trimmed[1]!.content).toContain('next request')
})

it.each(['volume', 'mixed', 'foreign summary', 'cursor'])(
  'uses only main chat entries above the access floor during compaction (%s)', async mode => {
    const { setSetting } = await import('../../store/db')
    const agentId = 'scope-' + mode
    const user = (content: string, meta = {}) => appendEntry({ agentId, kind: 'message', role: 'user', content, meta })
    const floor = user('FLOOR_PRIVATE').id
    const first = user(mode === 'volume' ? 'Short' : 'Keep order 73 ' + 'x'.repeat(5000))
    if (mode === 'foreign summary') {
      appendEntry({ agentId, kind: 'summary', role: 'system', content: 'TASK_PRIVATE',
        meta: { taskId: 7, coversUpTo: first.id } })
    } else {
      if (mode !== 'cursor') user('TASK_PRIVATE ' + 't'.repeat(5000), { taskId: 7 })
      appendEntry({ agentId, kind: 'tool-result', role: 'system', content: 'TASK_PRIVATE', meta: { taskId: 7 } })
      appendEntry({ agentId, kind: 'thinking', role: 'assistant', content: 'TASK_PRIVATE', meta: { taskId: 7 } })
      user('MISSION_PRIVATE', { missionRoot: 8 })
    }
    const current = user('Current question')
    const digests: string[] = []
    setSetting('contextBudgetTokens', { 'fixture/test': 1000 })
    try {
      const done = await maybeCompactHistory(agentId, 'fixture', 'test', async digest => {
        digests.push(digest)
        return 'Order 73'
      }, () => {}, floor)
      expect(done).toBe(mode !== 'volume')
      expect(digests).toHaveLength(done ? 1 : 0)
      expect(digests.join('')).not.toMatch(/_PRIVATE|Current question/)
      if (done) {
        expect(digests[0]).toContain('Keep order 73')
        const summary = getEntries(agentId).at(-1)!
        expect(summary.meta?.coversUpTo).toBe(first.id)
        expect(summary.meta?.coversUpTo).toBeLessThan(current.id)
      }
    } finally {
      setSetting('contextBudgetTokens', {})
    }
  }
)

it.each(['exact', 'one over', 'large summary', 'many rows', 'tool arguments', 'discarded results'])(
  'only sends a nonempty digest within the configured cap (%s)', async mode => {
    const { setSetting } = await import('../../store/db')
    const agentId = 'digest-limit-' + mode
    const user = (content: string) => appendEntry({ agentId, kind: 'message', role: 'user', content })
    const cursor = user('Already covered').id
    const exact = 2000 - '(previous summary) \nUSER: '.length - 61 // shortest clipped message, including ellipsis
    const previous = 'P'.repeat(mode === 'exact' ? exact : mode === 'one over' ? exact + 1 :
      mode === 'large summary' ? 3500 : 20)
    appendEntry({ agentId, kind: 'summary', role: 'system', content: previous, meta: { coversUpTo: cursor } })
    if (mode === 'discarded results') {
      for (let i = 0; i < 45; i++) {
        appendEntry({ agentId, kind: 'tool-result', role: 'system', content: 'r'.repeat(100) })
      }
      user('Recent')
    } else {
      user('x'.repeat(5000))
      if (mode === 'many rows') {
        for (let i = 0; i < 80; i++) {
          appendEntry({ agentId, kind: 'message', role: 'assistant', content: 'a'.repeat(40) })
        }
      }
      if (mode === 'tool arguments') {
        for (let i = 0; i < 6; i++) {
          appendEntry({ agentId, kind: 'tool-call', role: 'assistant', content: 'read', meta: { arguments: 'a'.repeat(600) } })
        }
      }
    }
    const current = user('CURRENT')
    const before = getEntries(agentId)
    const send = vi.fn(async (_digest: string) => 'New summary. '.repeat(40))
    const emit = vi.fn()
    setSetting('contextBudgetTokens', { 'fixture/test': 1001 })
    try {
      const done = await maybeCompactHistory(agentId, 'fixture', 'test', send, emit)
      if (mode === 'exact') {
        expect(done).toBe(true)
        expect(send).toHaveBeenCalledTimes(1)
        const digest = send.mock.calls[0]![0]
        expect(digest).toHaveLength(2000)
        expect(digest).toContain(previous)
        expect(digest).not.toContain('CURRENT')
        expect(getEntries(agentId).at(-1)?.meta?.coversUpTo).toBeLessThan(current.id)
      } else {
        expect(send.mock.calls.map(([text]) => text.length)).toEqual([])
        expect(done).toBe(false)
        expect(emit).not.toHaveBeenCalled()
        expect(getEntries(agentId)).toEqual(before)
      }
    } finally {
      setSetting('contextBudgetTokens', {})
    }
  }
)

it('advances only through whole turns that fit, retaining the unsummarized tail', async () => {
  const { setSetting } = await import('../../store/db')
  const { effectiveEntries } = await import('../history')
  const agentId = 'digest-prefix'
  const user = (content: string, meta = {}) => appendEntry({ agentId, kind: 'message', role: 'user', content, meta })
  const turns = Array.from({ length: 45 }, (_, i) => {
    const start = user('Order-' + i + '- ' + 'x'.repeat(100))
    const correction = user('Update-' + i + '- ' + 'y'.repeat(100), { revisionOf: start.id })
    return { start, correction }
  })
  const current = user('CURRENT')
  const send = vi.fn(async (_digest: string) => 'Partial summary')
  setSetting('contextBudgetTokens', { 'fixture/test': 1000 })
  try {
    expect(await maybeCompactHistory(agentId, 'fixture', 'test', send, () => {})).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    const digest = send.mock.calls[0]![0]
    expect(digest.length).toBeLessThanOrEqual(2000)
    const visible = effectiveEntries(getEntries(agentId))
    const last = turns.findIndex(t => t.correction.id === visible[0]!.meta?.coversUpTo)
    expect(last).toBeGreaterThanOrEqual(0)
    expect(last).toBeLessThan(turns.length - 1)
    expect(digest).toContain('Update-' + last + '-')
    expect(digest).not.toContain('Order-' + (last + 1) + '-')
    expect(visible.slice(1)).toEqual([...turns.slice(last + 1).flatMap(t => [t.start, t.correction]), current])
  } finally {
    setSetting('contextBudgetTokens', {})
  }
})

it('uses the saved personal rate at summary time and keeps missing usage unpriced', async () => {
  const { db, setSetting } = await import('../../store/db')
  const { piCacheEntryFor } = await import('../llm-pi')
  const { summarizeWithLlm } = await import('../compaction')
  const provider = { id: 'personal-price', name: 'Offline', kind: 'ollama' as const, enabled: true,
    baseUrl: 'http://127.0.0.1:9', apiKey: '' }
  const model = 'fixture:cloud'
  const agentId = 'personal-price-check'
  let measured = false
  const stream = vi.spyOn(piCacheEntryFor(provider).models, 'streamSimple').mockImplementation((async function* () {
    yield { type: 'text_delta', delta: 'Alfa' }
    yield { type: 'done', reason: 'stop', message: { usage: {
      input: measured ? 1000 : 0, output: measured ? 500 : 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0 }
    } } }
  }) as never)
  try {
    const summarize = () => summarizeWithLlm(provider, model, 'Brief', text => text, agentId)
    setSetting('providers.modelPrices', { [provider.id]: { [model]: { input: 2, output: 4 } } })
    await summarize()
    measured = true
    await summarize()
    setSetting('providers.modelPrices', {})
    await summarize()
    expect(db().prepare("SELECT input, output, cost_usd FROM model_usage WHERE agent_id=? AND source='compaction' ORDER BY id").all(agentId))
      .toEqual([
        { input: 0, output: 0, cost_usd: null },
        { input: 1000, output: 500, cost_usd: 0.004 },
        { input: 1000, output: 500, cost_usd: null }
      ])
  } finally {
    stream.mockRestore()
    setSetting('providers.modelPrices', {})
  }
})

it('keeps the end of covered user instructions when explanations compete for space', async () => {
  const { setSetting } = await import('../../store/db')
  const agentId = 'digest-user-constraints'
  const user = (content: string) => appendEntry({ agentId, kind: 'message', role: 'user', content })
  const first = user('For proposal Alfa use exclusively the source Quarzo-73. Budget ceiling 480 EUR. Draft only. Never send.')
  for (let n = 0; n < 40; n++) {
    user('Inventory ' + n + ' ' + 'x'.repeat(118))
    appendEntry({ agentId, kind: 'message', role: 'assistant', content: 'y'.repeat(85) })
  }
  const last = user('The new deadline is Monday.')
  setSetting('contextBudgetTokens', { 'fixture/constraints': 2200 })
  try {
    let digest = ''
    const compacted = await maybeCompactHistory(agentId, 'fixture', 'constraints', async text => {
      digest = text
      return 'Proposal Alfa is a draft and uses exclusively the source Quarzo-73. The budget ceiling is 480 EUR. Never send.'
    }, () => {})
    expect(compacted).toBe(true)
    const entries = getEntries(agentId)
    const cursor = Number(entries.at(-1)?.meta?.coversUpTo)
    expect(cursor).toBeGreaterThanOrEqual(first.id)
    expect(cursor).toBeLessThan(last.id)
    expect(digest.length).toBeLessThanOrEqual(4400)
    for (const entry of entries.filter(e => e.id <= cursor && e.role === 'user')) {
      expect(digest).toContain('USER: ' + entry.content)
    }
    const wire = JSON.stringify(buildMessages('system', entries))
    expect(wire).toContain('480 EUR. Never send.')
    expect(wire).toContain(last.content)
  } finally {
    setSetting('contextBudgetTokens', {})
  }
})

it('retains a long user correction past the ordinary message cut when it fits', async () => {
  const { incrementalDigest } = await import('../compaction')
  const opening = e(1, 'message', 'user', 'Prepare a draft.')
  const correction = e(2, 'message', 'user', 'x'.repeat(2200) + ' Do not send.', { revisionOf: 1 })
  const digest = incrementalDigest('Original brief', [opening, correction], 1600)
  expect(digest).toContain(correction.content)
  expect(digest!.length).toBeLessThanOrEqual(3200)
  expect(entriesToDigest([correction], { message: 8 })).toBe('USER: xxxxxxxx…')
})

it.each([39, 40, 41])('keeps a contiguous summary and corrections with %i short messages after a large turn', async count => {
  const { setSetting, db } = await import('../../store/db')
  const agentId = 'short-tail-' + count
  const user = (content: string, meta = {}) => appendEntry({ agentId, kind: 'message', role: 'user', content, meta })
  const floor = user('BELOW_FLOOR').id
  user('Quarzo-73, ceiling 480 EUR, draft only.')
  const large = appendEntry({ agentId, kind: 'message', role: 'assistant', content: 'a'.repeat(6000) })
  const first = user('Inventory')
  const change = user('Matte finish', { revisionOf: first.id })
  user('OTHER_TASK', { taskId: 7 })
  for (let n = 0; n < count - 5; n++) user('Line ' + n)
  const updated = user('Delivery now Monday. Never send.')
  const current = user('Confirm the limits')
  user('In one line', { revisionOf: current.id })
  setSetting('contextBudgetTokens', { 'test/short': 2000 })
  const send = vi.fn(async (_digest: string) => 'Quarzo-73, ceiling 480 EUR, draft only.')
  try {
    expect(await maybeCompactHistory(agentId, 'test', 'short', send, () => {}, floor)).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    const digest = send.mock.calls[0]![0]
    expect(digest).toContain('Quarzo-73')
    expect(digest).not.toMatch(/BELOW_FLOOR|OTHER_TASK|Delivery now|Confirm the limits/)
    expect(digest.length).toBeLessThanOrEqual(4000)
    const { historyScope } = await import('../history')
    const read = () => historyScope(getEntries(agentId, floor))
    const saved = read().at(-1)!
    expect(saved.meta?.coversUpTo).toBe(count === 39 ? large.id : change.id)
    expect(digest.includes('Matte finish')).toBe(count > 39)
    const wire = buildMessages('S', read(), ['image'])
    expect(wire.length).toBeLessThanOrEqual(41)
    expect(wire[1]!.content).toContain('Quarzo-73')
    expect(wire.slice(2).map(m => m.content.split('\n\n').at(-1))).toEqual(
      read().filter(row => row.kind === 'message' && row.id > Number(saved.meta?.coversUpTo)).map(row => row.content)
    )
    expect(wire.at(-3)!.content).toContain(updated.content)
    expect(wire.at(-2)!.images).toEqual(['image'])
    expect(wire.at(-1)!.images).toBeUndefined()
    db().close()
    db().open()
    expect(buildMessages('S', read(), ['image'])).toEqual(wire)
    expect(await maybeCompactHistory(agentId, 'test', 'short', send, () => {}, floor)).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    setSetting('contextBudgetTokens', {})
  }
})

it('does not request a summary when the live turn alone needs all forty places', async () => {
  const { setSetting } = await import('../../store/db')
  const agentId = 'forty-live'
  const user = (content: string, meta = {}) => appendEntry({ agentId, kind: 'message', role: 'user', content, meta })
  user('old'.repeat(2200))
  const live = user('current')
  for (let n = 1; n < 40; n++) user('Change ' + n, { revisionOf: live.id })
  const send = vi.fn(async () => 'Unusable summary')
  setSetting('contextBudgetTokens', { 'test/forty': 2000 })
  try {
    expect(await maybeCompactHistory(agentId, 'test', 'forty', send, () => {})).toBe(false)
    expect(send).not.toHaveBeenCalled()
    const wire = buildMessages('S', getEntries(agentId), ['image'])
    expect(wire).toHaveLength(41)
    expect(wire[1]!.images).toEqual(['image'])
    expect(wire.at(-1)!.content).toContain('Change 39')
  } finally {
    setSetting('contextBudgetTokens', {})
  }
})

it('counts repaired calls and ignores invisible notices when reserving the summary slot', () => {
  const rows = [
    e(1, 'message', 'user', 'x'.repeat(6500)),
    e(2, 'message', 'user', 'previous'),
    e(3, 'tool-call', 'assistant', 'inspect', { id: 'tool', name: 'inspect', arguments: '{}' }),
    ...Array.from({ length: 37 }, (_, i) => e(4 + i, 'message', 'user', 'line ' + i)),
    e(41, 'notice', 'system', 'internal')
  ]
  expect(planCompaction(rows, 2000)?.coversUpTo).toBe(3)
  rows.splice(3, 1)
  expect(planCompaction(rows, 2000)?.coversUpTo).toBe(1)
  const wire = buildMessages('S', [...rows, e(42, 'summary', 'system', 'Saved', { coversUpTo: 1 })])
  expect(wire).toHaveLength(41)
  expect(wire[1]!.content).toContain('Saved')
  expect(wire[3]!.toolCalls?.[0]?.id).toBe('tool')
  expect(wire[4]).toMatchObject({ role: 'tool', toolCallId: 'tool', content: 'interrupted' })
})
