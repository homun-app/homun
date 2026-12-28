import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, dialogPassThroughMock, parseHtml, textOf, findAll } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('../components/PageView', () => ({ PageView: () => null }))
vi.mock('../components/MemoryPanel', () => ({ MemoryPanel: () => null }))

const { Chat } = await import('../components/Chat')
const { useStore } = await import('../store')

const makeAgent = (status: 'idle' | 'running' | 'thinking' = 'idle') => ({
  id: 'bot-1',
  name: 'Bot',
  description: '',
  providerId: null,
  model: null,
  status,
  unread: 0,
  createdAt: 1
})

const entry = (id: number, over: Partial<TranscriptEntry>): TranscriptEntry => ({
  id,
  agentId: 'bot-1',
  kind: 'notice',
  role: 'system',
  content: '',
  meta: null,
  createdAt: id,
  ...over
})

const wake = (id: number) =>
  entry(id, { kind: 'message', role: 'user', content: '<comando_finito>ok</comando_finito>', meta: { initiator: 'SHELL_DONE' } })
const botMsg = (id: number, content = 'Ecco fatto.') =>
  entry(id, { kind: 'send-message', role: 'assistant', content, meta: { message: { type: 'text' } } })

function renderChat(entries: TranscriptEntry[], status: 'idle' | 'running' | 'thinking' = 'idle'): string {
  setStoreStateForRender(useStore, {
    rightPanel: false,
    openGroupId: null,
    activeId: 'bot-1',
    agents: [makeAgent(status)],
    providers: [],
    mainModel: null,
    tasks: [],
    openTaskId: null,
    subagents: [],
    openSubagentId: null,
    subEntries: [],
    botModelOpen: false,
    settingsOpen: false,
    settingsTab: null,
    liveReply: {},
    entries
  } as never)
  return renderHtml(createElement(Chat, {}))
}

describe('Avvisi nella chat', () => {
  it('mantiene le informazioni in riga e distingue avvisi ed errori nel riquadro', () => {
    const infoEntry = entry(1, { content: 'Turno ripreso dopo un’interruzione.', meta: { ui: { id: 'notice.resume' } } })
    const warnEntry = entry(3, { content: 'Coda piena: messaggio scartato.', meta: { ui: { id: 'notice.queueFull' } } })
    const errEntry = entry(5, { content: 'Errore dal modello: Request timed out.', meta: { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } } })
    // separate da messaggi del bot così restano righe singole visibili
    const root = parseHtml(renderChat([infoEntry, botMsg(2), warnEntry, botMsg(4), errEntry]))
    const notices = findAll(root, (n) => 'data-notice' in n.attrs)
    expect(notices).toHaveLength(3)
    for (const [i, n] of notices.entries()) {
      const cls = (n.attrs.class ?? '').split(/\s+/)
      expect(cls).toContain(i === 0 ? 'text-muted-foreground' : 'text-foreground')
      expect(cls.includes('bg-muted')).toBe(i !== 0)
      expect(n.attrs.role).toBe(i === 0 ? undefined : 'alert')
      expect(cls).not.toContain('text-waiting')
      expect(cls).not.toContain('text-destructive')
      if (i !== 0) {
        const sign = findAll(n, c => c.tag === 'svg')[0]!.parent!
        expect(sign.attrs.class).toContain(i === 1 ? 'text-waiting' : 'text-destructive')
      }
    }
    const svgs = notices.map((n) => findAll(n, (c) => c.tag === 'svg')[0]?.attrs.class ?? '')
    expect(svgs[0]).toContain('lucide-info')
    expect(svgs[1]).toContain('lucide-triangle-alert')
    expect(svgs[2]).toContain('lucide-circle-alert')
  })
})

describe('CE1 + CE2: gruppo di eventi in Chat (chiuso, vivo con +N prima, errore aperto fuori)', () => {
  it('errore superato dentro il gruppo chiuso, errore aperto in fondo fuori dal gruppo col bottone', () => {
    const root = parseHtml(renderChat([
      botMsg(1, 'Prima'),
      wake(2),
      entry(3, { content: 'Errore dal modello: Request timed out.', meta: { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } } }),
      wake(4),
      entry(5, { content: 'Il modello non risponde (no token within 150 s): turno interrotto.', meta: { ui: { id: 'notice.modelNotResponding', values: { why: 'no token within 150 s' } } } }),
      entry(6, { content: 'Coda piena: messaggio scartato.', meta: { ui: { id: 'notice.queueFull' } } }),
      botMsg(7, 'Dopo'),
      entry(8, { content: 'Errore dal modello: Request timed out.', meta: { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } } })
    ]))
    const groups = findAll(root, (n) => n.attrs['data-testid'] === 'system-events-group')
    expect(groups).toHaveLength(1)
    // G6: il gruppo resta nella colonna della risposta del bot (max-w-[85%]) e senza -mx-3
    expect((groups[0]!.attrs.class ?? '').split(/\s+/)).toContain('max-w-[85%]')
    expect(findAll(groups[0]!, (n) => (n.attrs.class ?? '').includes('-mx-3'))).toHaveLength(0)
    const toggle = findAll(groups[0]!, (n) => n.attrs['data-testid'] === 'system-events-toggle')[0]!
    expect(toggle.attrs['aria-expanded']).toBe('false')
    expect(textOf(toggle)).toContain('2 avvii automatici · 2 errori del modello · …')
    // chiuso: le righe interne non sono montate
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'system-events-list')).toHaveLength(0)
    // l'errore aperto in fondo resta fuori dal gruppo col bottone Scegli un modello
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'notice-choose-model')).toHaveLength(1)
  })

  it('mentre il bot lavora: il gruppo in fondo è aperto, con «+2 prima» e al massimo 6 righe visibili', () => {
    const root = parseHtml(renderChat([
      botMsg(1, 'Parto'),
      wake(2),
      entry(3, { content: 'Coda piena: messaggio scartato.', meta: { ui: { id: 'notice.queueFull' } } }),
      wake(4),
      entry(5, { content: 'Turno ripreso dopo un’interruzione.', meta: { ui: { id: 'notice.resume' } } }),
      wake(6),
      entry(7, { content: 'Approvazione scaduta.', meta: { ui: { id: 'notice.approvalExpired' } } }),
      wake(8),
      entry(9, { content: 'Limite di passi raggiunto.', meta: { ui: { id: 'notice.stepsLimit' } } })
    ], 'running'))
    const group = findAll(root, (n) => n.attrs['data-testid'] === 'system-events-group')[0]!
    expect(group.attrs['data-live']).toBe('true')
    const toggle = findAll(group, (n) => n.attrs['data-testid'] === 'system-events-toggle')[0]!
    expect(toggle.attrs['aria-expanded']).toBe('true')
    const more = findAll(group, (n) => n.attrs['data-testid'] === 'system-group-more')[0]!
    expect(textOf(more)).toBe('+2 prima')
    const list = findAll(group, (n) => n.attrs['data-testid'] === 'system-events-list')[0]!
    // 1 nodo "+2 prima" + 6 righe visibili
    expect(list.children).toHaveLength(7)
  })
})

describe('CE5: parole chiare e motivo tecnico nei «Dettagli tecnici» chiusi (anche per entry vecchie nel DB)', () => {
  it('notice.agentBusyDiscard, notice.modelNotResponding e notice.modelError usano i testi nuovi dal catalogo e spostano il testo tecnico nei Dettagli tecnici', () => {
    const root = parseHtml(renderChat([
      // entry vecchie col vecchio content salvato nel DB: il catalogo le rende col testo nuovo
      entry(1, { content: 'Agente occupato: messaggio scartato (la coda vive nella tabella jobs del daemon).', meta: { ui: { id: 'notice.agentBusyDiscard' } } }),
      botMsg(2, 'Ok'),
      entry(3, { content: 'Il modello non risponde (no token within 150 s): turno interrotto.', meta: { ui: { id: 'notice.modelNotResponding', values: { why: 'no token within 150 s' } } } }),
      botMsg(4, 'Ok'),
      entry(5, { content: 'Errore dal modello: Request timed out.', meta: { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } } })
    ]))
    const notices = findAll(root, (n) => 'data-notice' in n.attrs)
    expect(notices).toHaveLength(3)
    const noticeTexts = notices.map(textOf)
    expect(noticeTexts[0]).toBe('Il bot era occupato e questo messaggio non è entrato in coda. Rimandalo quando ha finito.')
    expect(noticeTexts[0]).not.toMatch(/jobs|daemon|tabella/i)
    expect(noticeTexts[1]).toContain('Il modello non ha risposto in tempo e il bot si è fermato.')
    expect(noticeTexts[1]).not.toContain('no token within 150 s')
    expect(noticeTexts[2]).toContain('Il modello ha restituito un errore.')
    expect(noticeTexts[2]).not.toContain('Request timed out.')
    const details = findAll(root, (n) => n.attrs['data-testid'] === 'notice-tech-details')
    expect(details).toHaveLength(2)
    expect(details.every((d) => !('open' in d.attrs))).toBe(true)
    expect(textOf(details[0]!)).toContain('Dettagli tecnici')
    expect(textOf(details[0]!)).toContain('no token within 150 s')
    expect(textOf(details[1]!)).toContain('Dettagli tecnici')
    expect(textOf(details[1]!)).toContain('Request timed out.')
  })
})

describe('CE6: dentro il gruppo aperto nessuna notice mostra bottoni d’azione; restano testo, icona, «· N volte» e «Dettagli tecnici»', () => {
  const retryMeta = { kind: 'user-message', payload: { text: 'ciao', initiator: 'SHELL_DONE' } }

  it('dentro il gruppo aperto: 0 bottoni d’azione per tutte le notice (restano testo, icone, «· 2 volte» e «Dettagli tecnici»)', () => {
    const root = parseHtml(renderChat([
      botMsg(1, 'Prima'),
      entry(2, { content: 'Errore dal modello: Request timed out.', meta: { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } } }),
      entry(3, { content: 'Il modello non risponde (no token within 150 s): turno interrotto.', meta: { ui: { id: 'notice.modelNotResponding', values: { why: 'no token within 150 s' } } } }),
      entry(4, { content: 'Risposta vuota: il modello ha restituito solo ragionamento', meta: { ui: { id: 'notice.modelEmpty', values: { why: 'reasoning' } }, retry: retryMeta } }),
      entry(5, { content: 'Risposta vuota: il modello ha restituito solo ragionamento', meta: { ui: { id: 'notice.modelEmpty', values: { why: 'reasoning' } }, retry: retryMeta } }),
      entry(6, { content: 'Manca il permesso Accessibilità.', meta: { ui: { id: 'notice.computerAccessibility' } } }),
      entry(7, { content: 'Una memoria è in quarantena.', meta: { ui: { id: 'notice.memoryQuarantined' }, memoryId: 'm1' } }),
      entry(8, { content: 'Scegli un modello per continuare.', meta: { ui: { id: 'notice.needModel' } } })
    ], 'running'))

    const group = findAll(root, (n) => n.attrs['data-testid'] === 'system-events-group')[0]!
    expect(group).toBeDefined()
    const list = findAll(group, (n) => n.attrs['data-testid'] === 'system-events-list')[0]!
    expect(list).toBeDefined()
    expect(list.children).toHaveLength(6)

    // 0 bottoni d'azione dentro il gruppo aperto
    expect(findAll(list, (n) => n.tag === 'button')).toHaveLength(0)

    // restano: le notice con icona, il testo, «· 2 volte» e i «Dettagli tecnici»
    const notices = findAll(list, (n) => 'data-notice' in n.attrs)
    expect(notices).toHaveLength(6)
    for (const n of notices) {
      expect(findAll(n, (c) => c.tag === 'svg').length).toBeGreaterThanOrEqual(1)
    }
    const listText = textOf(list)
    expect(listText).toContain('Il modello ha restituito un errore.')
    expect(listText).toContain('Il modello non ha risposto in tempo e il bot si è fermato.')
    expect(listText).toContain('Risposta vuota: il modello ha restituito solo ragionamento · 2 volte')
    const details = findAll(list, (n) => n.attrs['data-testid'] === 'notice-tech-details')
    expect(details).toHaveLength(2)
    expect(textOf(details[0]!)).toContain('Request timed out.')
    expect(textOf(details[1]!)).toContain('no token within 150 s')
  })

  it('fuori dal gruppo (errore aperto CE2 e notice isolate fra contenuti) i bottoni d’azione restano', () => {
    const root = parseHtml(renderChat([
      botMsg(1, 'Uno'),
      // notice isolate fra contenuti (gruppo di 1 riga → non entra nel gruppo)
      entry(2, { content: 'Risposta vuota: il modello ha restituito solo ragionamento', meta: { ui: { id: 'notice.modelEmpty', values: { why: 'reasoning' } }, retry: retryMeta } }),
      botMsg(3, 'Due'),
      entry(4, { content: 'Una memoria è in quarantena.', meta: { ui: { id: 'notice.memoryQuarantined' }, memoryId: 'm1' } }),
      botMsg(5, 'Tre'),
      entry(6, { content: 'Scegli un modello per continuare.', meta: { ui: { id: 'notice.needModel' } } }),
      botMsg(7, 'Quattro'),
      // gruppo in fondo con errore aperto tirato fuori (CE2)
      wake(8),
      entry(9, { content: 'Il modello non risponde (no token within 150 s): turno interrotto.', meta: { ui: { id: 'notice.modelNotResponding', values: { why: 'no token within 150 s' } } } }),
      entry(10, { content: 'Errore dal modello: Request timed out.', meta: { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } } })
    ]))

    expect(findAll(root, (n) => n.attrs['data-testid'] === 'system-events-group')).toHaveLength(1)
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'notice-retry')).toHaveLength(1)
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'memory-quarantined-open')).toHaveLength(1)
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'need-model-choose')).toHaveLength(1)
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'notice-choose-model')).toHaveLength(1)
  })
})

it('la regola mostra prima la domanda, poi la condizione e la scelta', () => {
  for (const kind of ['allow', 'block']) {
    const message = { type: 'rule', kind, text: 'legge i listini dei fornitori.' }
    const root = parseHtml(renderChat([entry(1, { kind: 'send-message', role: 'assistant', meta: { message } })]))
    const add = findAll(root, n => n.tag === 'button' && textOf(n) === 'Aggiungi regola')[0]!
    const card = add.parent!.parent!
    expect(card.children.map(textOf)).toEqual([
      kind === 'allow' ? 'Vuoi che lo faccia sempre da solo?' : 'Vuoi che ti chieda sempre il permesso?',
      kind === 'allow' ? 'Regola proposta: continua da solo quando legge i listini dei fornitori.' : 'Regola proposta: fermati e chiedimi sempre quando legge i listini dei fornitori.',
      'Aggiungi regolaIgnora'
    ])
    expect(add.parent!.children[1]!.attrs.class).toContain('border-input')
    expect(findAll(card, n => n.tag === 'svg')).toHaveLength(0)
  }
})

it('il collegamento scaduto offre Riconnetti e conserva il motivo, senza promettere la ripresa', () => {
  const message = { type: 'connector', connectorId: 'gmail', name: 'Gmail', reason: 'Per controllare la posta.' }
  const root = parseHtml(renderChat([entry(1, { kind: 'send-message', role: 'assistant', meta: { message, needsAuth: true } })]))
  const alert = findAll(root, n => n.attrs['data-testid'] === 'connector-card')[0]!
  expect(alert.attrs.role).toBe('alert')
  const [messageRow, actions] = alert.children
  expect(messageRow!.children.at(-1)!.text).toBe('Il collegamento a Gmail è scaduto.')
  expect(textOf(messageRow!.children.at(-1)!.children[0]!).trim()).toBe('Per controllare la posta.Tramite Composio: login e azioni passano dai suoi server')
  expect(textOf(actions!)).toBe('Riconnetti')
  expect(findAll(alert, n => n.tag === 'button')[0]!.attrs.class).toContain('border-input')
})

it('la regola proposta mostra i caratteri nascosti prima di «Aggiungi regola»', () => {
  const message = { type: 'rule', kind: 'allow', text: 'legge i\u202e listini', why: 'per\u200b te' }
  const text = textOf(parseHtml(renderChat([entry(1, { kind: 'send-message', role: 'assistant', meta: { message } })])))
  expect(text).toContain('legge i\\u{202e} listini')
  expect(text).toContain('per\\u{200b} te')
})
