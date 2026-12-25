import { prepareDraft } from '../../shared/chat-draft'
// BC3 (fase beta.4 — correzioni): un messaggio scritto nella casella mentre
// il turno è fermo su AWAITING_USER e l'ultima entry del bot è una card
// ask_user ancora senza risposta DIVENTA la risposta a quella card
// (respondedTo = id della card, come il campo «Scrivi tu…»: niente bola
// doppia, il modello la riceve come risposta). La logica sta in UN punto
// solo, dove chat:send accoda (enqueueUserMessage) — così vale anche per i
// messaggi che arrivano da altri canali. Una card più vecchia di un'altra
// entry del bot (testo, altra card) NON si collega: conta solo l'ultima.
// Store reale su directory temporanea, come queue.test.ts.
import { describe, expect, it, beforeAll, beforeEach, afterAll } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { join } from 'node:path'
import {
  setDataDir, dataDir, db, createAgent, getEntries, appendEntry, updateEntryMeta
} from '../../main/store/db'
import { enqueueUserMessage } from '../enqueue'
import type { SandbotEvent, TranscriptEntry } from '../../shared/types'

const AGENT = 'agent_card'

let events: SandbotEvent[]
const emit: (e: SandbotEvent) => void = (e) => events.push(e)

/** Una card ask_user del bot (send-message assistant, meta.message widget). */
const widgetEntry = (extraMeta: Record<string, unknown> = {}): Parameters<typeof appendEntry>[0] => ({
  agentId: AGENT, kind: 'send-message', role: 'assistant', content: 'Per cosa mi vuoi?',
  meta: {
    message: { type: 'widget', prompt: 'Per cosa mi vuoi?', options: [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }] },
    ...extraMeta
  }
})

/** L'evento di fine turno (meta.turnEnd). */
const turnEndEntry = (turnEnd: string): Parameters<typeof appendEntry>[0] => ({
  agentId: AGENT, kind: 'event', role: 'system', content: `[${turnEnd}]`,
  meta: { turnEnd }
})

beforeAll(() => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-cardanswer-test-'))
  setDataDir(dir)
  dataDir()
  db()
})
afterAll(() => rmSync(dataDir(), { recursive: true, force: true }))

beforeEach(() => {
  events = []
  const d = db()
  d.exec('DELETE FROM jobs')
  d.exec('DELETE FROM entries')
  d.exec('DELETE FROM agents')
  createAgent('Prova', '')
})

describe('BC3: il messaggio scritto nella casella chiude la card ask_user', () => {
  it('card in attesa (AWAITING_USER) + messaggio → respondedTo e la card mostra «Hai scritto»', () => {
    const card = appendEntry(widgetEntry())
    appendEntry(turnEndEntry('AWAITING_USER'))
    const job = enqueueUserMessage(db(), AGENT, 'Le fatture dei miei clienti', undefined, emit)!
    expect(job).toBeTruthy()
    expect(job.payload).toMatchObject({ text: 'Le fatture dei miei clienti', respondedTo: card.id })
    // la card registra la risposta libera, come il campo «Scrivi tu…»
    const updated = getEntries(AGENT).find((e) => e.id === card.id)!
    expect((updated.meta as { respondedValue?: unknown }).respondedValue).toBe('Le fatture dei miei clienti')
  })

  it('keeps document text out of a pending answer card', () => {
    appendEntry(widgetEntry())
    appendEntry(turnEndEntry('AWAITING_USER'))
    const { text } = prepareDraft('Compare', [{ name: 'list.txt', size: 2, text: '42' }])
    const job = enqueueUserMessage(db(), AGENT, text, undefined, emit)!
    expect(job.payload).toEqual({ text })
  })

  it('card GIÀ risposta → il messaggio resta un messaggio normale (niente respondedTo)', () => {
    const card = appendEntry(widgetEntry())
    appendEntry(turnEndEntry('AWAITING_USER'))
    updateEntryMeta(card.id, { ...card.meta, respondedValue: 'a' })
    const job = enqueueUserMessage(db(), AGENT, 'un altro messaggio', undefined, emit)!
    expect(job.payload).toEqual({ text: 'un altro messaggio' })
  })

  it('card seguita da un messaggio del bot (turno dopo, FINISHED) → niente collegamento', () => {
    const card = appendEntry(widgetEntry())
    appendEntry(turnEndEntry('AWAITING_USER'))
    appendEntry({ agentId: AGENT, kind: 'message', role: 'user', content: 'primo messaggio' })
    appendEntry({ agentId: AGENT, kind: 'send-message', role: 'assistant', content: 'una risposta del bot', meta: { message: { type: 'text', text: 'una risposta del bot' } } })
    appendEntry(turnEndEntry('FINISHED'))
    const job = enqueueUserMessage(db(), AGENT, 'secondo messaggio', undefined, emit)!
    expect(job.payload).toEqual({ text: 'secondo messaggio' })
    const updated = getEntries(AGENT).find((e) => e.id === card.id)! as TranscriptEntry
    expect((updated.meta as { respondedValue?: unknown }).respondedValue).toBeUndefined()
  })

  it('senza AWAITING_USER (nessun turno aperto) → niente collegamento', () => {
    const card = appendEntry(widgetEntry())
    appendEntry(turnEndEntry('FINISHED'))
    const job = enqueueUserMessage(db(), AGENT, 'ciao', undefined, emit)!
    expect(job.payload).toEqual({ text: 'ciao' })
    expect(job.payload).not.toHaveProperty('respondedTo')
  })

  it('la card di un TASK non si collega dalla casella della chat (si risponde nella vista del task)', () => {
    appendEntry(widgetEntry({ taskId: 7 }))
    appendEntry({ ...turnEndEntry('AWAITING_USER'), meta: { turnEnd: 'AWAITING_USER', taskId: 7 } })
    const job = enqueueUserMessage(db(), AGENT, 'dalla chat principale', undefined, emit)!
    expect(job.payload).toEqual({ text: 'dalla chat principale' })
  })
})

describe('implicit answers stay within the waiting turn', () => {
  const notices = () => {
    for (let i = 0; i < 4; i++) {
      appendEntry({ agentId: AGENT, kind: 'notice', role: 'system', content: 'Empty response' })
    }
  }

  it.each(['assistant', 'user', 'prior turn', 'new card', 'approval', 'task'] as const)(
    'does not attach a new request across %s', boundary => {
      const card = appendEntry(widgetEntry())
      appendEntry(turnEndEntry('AWAITING_USER'))
      if (boundary === 'prior turn') appendEntry(turnEndEntry('AWAITING_USER'))
      else if (boundary === 'new card') appendEntry(widgetEntry())
      else if (boundary === 'approval') {
        appendEntry({ agentId: AGENT, kind: 'approval', role: 'system', content: 'Confirm?' })
      } else if (boundary === 'task') {
        appendEntry(widgetEntry())
        appendEntry({ ...turnEndEntry('AWAITING_USER'), meta: { turnEnd: 'AWAITING_USER', taskId: 7 } })
      } else appendEntry({ agentId: AGENT, kind: 'message', role: boundary, content: 'Next message' })
      notices()
      const job = enqueueUserMessage(db(), AGENT, 'Summarize Alfa', undefined, emit)!
      expect(job.payload).toEqual({ text: 'Summarize Alfa' })
      expect(getEntries(AGENT).find(e => e.id === card.id)?.meta).not.toHaveProperty('respondedValue')
    }
  )

  it('keeps a current question answerable through diagnostic notices', () => {
    const card = appendEntry(widgetEntry())
    appendEntry(turnEndEntry('AWAITING_USER'))
    notices()
    expect(enqueueUserMessage(db(), AGENT, 'Friday', undefined, emit)?.payload)
      .toEqual({ text: 'Friday', respondedTo: card.id })
  })
})

it.each(['done', 'failed', 'cancelled'] as const)('rejects late replies to %s while the same-title task stays answerable', async status => {
  const { createTask, updateTask } = await import('../../main/store/db')
  const { enqueueWidgetResponse } = await import('../enqueue')
  const old = createTask(AGENT, 'Report')
  const active = createTask(AGENT, 'Report')
  const stale = appendEntry(widgetEntry({ taskId: old.id }))
  const current = appendEntry(widgetEntry({ taskId: active.id }))
  updateTask(old.id, { status })
  updateTask(active.id, { status: 'needs_input' })
  expect(enqueueWidgetResponse(db(), AGENT, stale.id, 'a', emit)).toBeNull()
  expect(getEntries(AGENT).find(e => e.id === stale.id)?.meta?.respondedValue).toBeUndefined()
  expect(events).toHaveLength(0)
  expect(db().prepare('SELECT count(*) n FROM jobs').get()?.n).toBe(0)
  expect(enqueueWidgetResponse(db(), AGENT, current.id, 'b', emit)?.payload)
    .toMatchObject({ taskId: active.id, respondedTo: current.id })
})
