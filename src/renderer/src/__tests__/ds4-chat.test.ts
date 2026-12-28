// Fase design (DS4, Chat): la pagina della chat ai token di DS1 — la colonna
// di lettura, i messaggi, le righe di sistema, il campo di scrittura — e la
// correzione di DS3 alla testata (la riga interna che riempie la testata).
// Chat VERA resa in node (react-dom/server), come message-actions.test.ts e
// empty-reply-chat.test.ts: qui si guarda la VISTA — struttura e classi dei
// token — e, dove serve, il CSS compilato da styles.css (che una classe
// esista lo dice solo l'output).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, dialogPassThroughMock, parseHtml, findAll, textOf, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('../components/PageView', () => ({ PageView: () => null }))
vi.mock('../components/MemoryPanel', () => ({ MemoryPanel: () => null }))

const { Chat } = await import('../components/Chat')
const { TeamChat } = await import('../components/TeamChat')
const { useStore } = await import('../store')

const classes = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter(Boolean)
const has = (node: HtmlNode, cls: string): boolean => classes(node).includes(cls)
const first = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode => findAll(root, pred)[0]!
const source = (f: string): string => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')

const agent = { id: 'bot-1', name: 'Trello', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }
const group = {
  id: 7, name: 'Weekend Torino', description: '', createdBy: 'user', coordinatorId: 'a1',
  members: [{ agentId: 'a1', name: 'Capo', coordinator: true }],
  createdAt: 1, lastMessageAt: null, autonomy: 'box' as const
}

/** La chat del bot, con le entry e lo stato del caso (tutto chiuso). */
function renderChat(patch: Record<string, unknown> = {}): HtmlNode {
  setStoreStateForRender(useStore, {
    rightPanel: false, openGroupId: null, activeId: 'bot-1', agents: [agent],
    providers: [], mainModel: null, tasks: [], openTaskId: null, entries: [],
    subagents: [], openSubagentId: null, subEntries: [],
    botModelOpen: false, settingsOpen: false, settingsTab: null,
    ...patch
  } as never)
  return parseHtml(renderHtml(createElement(Chat, {})))
}

function renderTeamChat(): HtmlNode {
  setStoreStateForRender(useStore, {
    openGroupId: 7, groups: [group], groupMessages: [], groupCards: [], groupPending: [], groupPendingCount: {},
    groupActivity: [], groupReviewerPassed: [], approvalsQueueOpen: false, agents: [], openPageInfo: null,
    rightPanel: false
  } as never)
  return parseHtml(renderHtml(createElement(TeamChat)))
}

describe('DS3 (correzione): la riga interna della testata riempie la testata', () => {
  // in una riga flex una figlia è larga quanto il suo contenuto: senza w-full la
  // riga interna non lascia spazio al flex-1 che centra la pillola, e la pillola
  // resta a sinistra (lo ha misurato il coordinatore dal vivo: x ≈ 360)
  const check = (root: HtmlNode, dove: string): void => {
    const head = first(root, (n) => n.attrs['data-col-head'] === 'chat')
    // la testata è la riga dei 52: una riga flex, fascia di trascinamento
    for (const cls of ['drag-region', 'h-col-head', 'flex']) expect(has(head, cls), `${dove}: ${cls}`).toBe(true)
    expect(head.children).toHaveLength(1)
    const row = head.children[0]!
    expect(has(row, 'w-full'), `${dove}: la riga interna è larga quanto la testata`).toBe(true)
    // fase barra-ritocchi (BR5): anche in Chat la pillola sta nel contenitore
    // che centra (come in TeamChat, che non l'ha mai perso) — la riga non è
    // più justify-between (acfa06559); la forma la guarda chat-barra-ritocchi.test.ts
    const centre = first(row, (n) => has(n, 'justify-center'))
    expect(has(centre, 'flex-1'), `${dove}: lo spazio che centra la pillola`).toBe(true)
  }

  it('in Chat la figlia della testata porta w-full', () => {
    check(renderChat(), 'Chat')
  })

  it('in TeamChat la figlia della testata porta w-full', () => {
    check(renderTeamChat(), 'TeamChat')
  })

  it('compilate: w-full è il 100% della testata (non una classe morta)', async () => {
    const css = await compileRenderer(['w-full', 'flex-1', 'justify-center'])
    expect(deadClasses(css, ['w-full', 'flex-1', 'justify-center'])).toEqual([])
    expect(css).toMatch(/\.w-full\s*\{\s*width:\s*100%;/)
  })
})

describe('fase chat-carattere (CC3): la colonna della squadra ha il ritmo della chat uno-a-uno', () => {
  // chat-leggera (RC2) portò la chat uno-a-uno da 12 a 24 px fra le righe; la squadra era rimasta a 12
  // (la domanda aperta n. 3 di quella fase, approvata): stessa colonna di lettura, stesso ritmo
  const colonna = (root: HtmlNode): HtmlNode => first(root, (n) => has(n, 'pt-16') && has(n, 'pb-4'))
  it('24 px fra le righe (gap-6) in entrambe le chat, e più 12 (gap-3)', () => {
    for (const [nome, root] of [['Chat', renderChat()], ['TeamChat', renderTeamChat()]] as const) {
      expect(has(colonna(root), 'gap-6'), nome).toBe(true)
      expect(has(colonna(root), 'gap-3'), nome).toBe(false)
    }
  })

  it('compilate: gap-6 sono 24 px (non una classe morta)', async () => {
    const css = await compileRenderer(['gap-6'])
    expect(deadClasses(css, ['gap-6'])).toEqual([])
    expect(css).toMatch(/\.gap-6\s*\{[^}]*gap:\s*calc\(var\(--spacing\)\s*\*\s*6\)/)
  })
})

describe('fase aspetto (A4): i due ritocchi minimi della colonna chat', () => {
  it('la mascotte nel titolo della chat è da 16 px e FERMA — stato idle anche mentre il bot lavora, dentro .bot-ferma (che spegne le animazioni CSS)', () => {
    // il bot sta LAVORANDO: la mascotte del titolo resta ferma lo stesso
    const root = renderChat({ agents: [{ ...agent, status: 'running' }] })
    const head = first(root, (n) => n.attrs['data-col-head'] === 'chat')
    const pill = first(head, (n) => n.tag === 'button' && n.attrs['aria-expanded'] !== undefined)
    const bot = first(pill, (n) => classes(n).includes('bot'))
    expect(classes(bot)).toContain('bot--idle')
    expect(classes(bot).some((c) => /^bot--(thinking|speaking|waiting)$/.test(c))).toBe(false)
    expect(bot.attrs.style).toMatch(/width:\s*16px/)
    expect(bot.attrs.style).toMatch(/height:\s*16px/)
    // il padre è l'involucro .bot-ferma: niente riquadro (solo disposizione)
    expect(has(bot.parent!, 'bot-ferma')).toBe(true)
    expect(classes(bot.parent!).some((c) => /^(bg|border|rounded)-/.test(c))).toBe(false)
    // la regola che spegne il respiro c'è, con !important; lo SMIL lo mette in pausa Chat sul suo svg
    expect(source('../styles.css')).toMatch(/\.bot-ferma \.bot,\s*\.bot-ferma \.bot \*\s*\{\s*animation:\s*none\s*!important;\s*\}/)
    expect(source('../components/Chat.tsx')).toMatch(/mascotRef\.current\?\.querySelector\('svg'\)[\s\S]{0,160}pauseAnimations\?\.\(\)/)
  })

  it('il pulsante di invio è già come la spec: primary quando c\'è testo, neutro a campo vuoto (disabled) — Chat non lo tocca', () => {
    // il bottone è uno solo per chat e squadra: il default di Button (primary), grigio finché non c'è testo
    expect(source('../components/Chat.tsx')).toMatch(/<ComposerSend [^>]*disabled=\{!text\.trim\(\) \|\| draft\.busy\}/)
    expect(source('../components/ui/composer.tsx')).toMatch(/<Button \{\.\.\.props\} type="submit" size="sm" icon/)
    // e il primary ha il suo verde anche al passaggio
    expect(source('../components/ui/button.tsx')).toMatch(/primary:\s*'border-primary bg-primary text-primary-foreground hover:bg-primary-hover/)
    // spento è lo stesso bottone al 45%; mentre lavora resta pieno
    expect(source('../components/ui/button.tsx')).toMatch(/disabled:pointer-events-none disabled:opacity-45 disabled:aria-busy:opacity-100/)
  })
})
