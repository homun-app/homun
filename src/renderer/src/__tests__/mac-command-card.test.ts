// fase cartelle-mac (CM6): la card di comando_mac — il comando in chiaro e i
// motivi; di livello 2 (ciò che non è sola lettura: scrive, mdfind, …) SOLO
// Consenti e Rifiuta: niente «Altre scelte», niente concessione, niente regola
// (chiede ogni volta); di livello 1 (sola lettura, primo uso) le scelte di
// run-command (per questo turno, sempre). Il modello puro è approval-app.ts.
//
// fase comandi-mac (CM-B, tappa 2): quel comportamento resta SOLO per le card
// col meta vecchio (macCommandAlwaysAsk), quelle già scritte prima della
// fase. Col meta nuovo (macCommandAlways del loop) la card di livello 2
// offre «Consenti sempre» a questo bot o a tutti i bot, e senza «sempre»
// (mdfind, …) la voce compare spenta col motivo: i controlli di CM6 non si
// tolgono, quelli della fase stanno qui sotto e in comandi-mac-card.test.ts
// (card, centro «Da approvare», pagina).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, type HtmlNode } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

vi.mock('../components/ui/dropdown-menu', () => {
  const pass = (tag: string) => ({ children, ...rest }: { children?: unknown } & Record<string, unknown>) => createElement('div', { 'data-mock': tag, ...rest }, children as never)
  return { DropdownMenu: pass('dropdown'), DropdownMenuTrigger: pass('dropdown-trigger'), DropdownMenuContent: pass('dropdown-content'), DropdownMenuItem: pass('dropdown-item') }
})
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('../components/PageView', () => ({ PageView: () => null }))
vi.mock('../components/MemoryPanel', () => ({ MemoryPanel: () => null }))

const { Chat } = await import('../components/Chat')
const { useStore } = await import('../store')

const agent = { id: 'bot-chat', name: 'Bot', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1 }
const card = (over: Record<string, unknown>): TranscriptEntry => ({
  id: 1, agentId: 'bot-chat', kind: 'approval', role: 'system', content: 'comando_mac: echo non è nell’elenco dei comandi di sola lettura sul Mac', createdAt: 1,
  meta: {
    approvalId: 'mc-1', tool: 'comando_mac', status: 'pending', input: { command: 'echo x > file.txt' }, keys: [],
    ui: { id: 'approval.macNotReadOnly', values: { key: 'echo' } },
    ...over
  }
})
const render = (entries: TranscriptEntry[]): HtmlNode => {
  setStoreStateForRender(useStore, {
    rightPanel: false, openGroupId: null, activeId: 'bot-chat', agents: [agent], providers: [], mainModel: null, entries, tasks: [],
    botModelOpen: false, settingsOpen: false, settingsTab: null, approvalsAll: [], approvalsSnoozed: {}, approvalsOpen: false, approvalsBannerCollapsed: false,
    approvalsBotCount: {}, groupPendingCount: {}
  })
  return parseHtml(renderHtml(createElement(Chat, {})))
}
const byTestid = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
const buttons = (card: HtmlNode): string[] => findAll(card, (n) => n.tag === 'button').map((n) => textOf(n))

describe('CM6: la card di comando_mac', () => {
  it('livello 2 (echo x > file) col meta vecchio di CM6 (macCommandAlwaysAsk): il comando e il motivo in chiaro; SOLO Consenti e Rifiuta — niente «Altre scelte», niente regola', () => {
    const tree = render([card({ macCommandAlwaysAsk: true })])
    const c = byTestid(tree, 'card-approvazione')[0]!
    const t = textOf(c)
    expect(t).toContain('vuole eseguire un comando sul Mac')
    expect(t).toContain('echo x > file.txt')
    expect(t).toContain('non è nell’elenco dei comandi di sola lettura sul Mac')
    expect(byTestid(c, 'approval-allow')).toHaveLength(1)
    expect(buttons(c).filter((b) => b === 'Rifiuta')).toHaveLength(1)
    expect(buttons(c).some((b) => b.includes('Altre scelte'))).toBe(false)
  })

  it('livello 1 (sola lettura, primo uso): le scelte di run-command — per questo turno e sempre', () => {
    const tree = render([card({ keys: ['ls'], ui: { id: 'approval.rcRequires', values: { key: 'ls' } } })])
    const c = byTestid(tree, 'card-approvazione')[0]!
    expect(byTestid(c, 'approval-altre-scelte')).toHaveLength(1)
    expect(textOf(c)).toContain('ls richiede approvazione')
  })

  it('il modello puro: il meta vecchio di CM6 non offre scelte (e spenge sempre e turno); la concessione di comando_mac è un «comando»', async () => {
    const { approvalChoicesOf, approvalOptionFlags, grantKindOf } = await import('../lib/approval-app')
    expect(approvalChoicesOf('comando_mac', { macCommandAlwaysAsk: true, input: { command: 'echo x > file' } })).toEqual([])
    expect(approvalOptionFlags('comando_mac', { macCommandAlwaysAsk: true })).toEqual({ noAlways: true, noTurn: true })
    expect(approvalChoicesOf('comando_mac', { keys: ['ls'] }).map((c) => c.kind)).toEqual(['turn', 'always'])
    expect(grantKindOf('comando_mac')).toBe('comando')
  })
})

// ---- fase comandi-mac (CM-B, tappa 2): col meta NUOVO del loop ----

/** il meta che il loop scrive (loop.ts) per una riga di livello 2 che si può concedere per chiave */
const LIVELLO_2_NUOVO = {
  keys: ['ls', 'sed'], neverAuto: true, macCommandAlways: { offered: true, readOnly: false },
  ui: [{ id: 'approval.macNotReadOnly', values: { key: 'sed' } }, { id: 'approval.rcRequires', values: { key: 'ls' } }, { id: 'approval.rcRequires', values: { key: 'sed' } }]
}
/** mdfind: un servizio del Mac, mai «sempre» (MAC_NEVER_ALWAYS) */
const MDFIND_NUOVO = {
  keys: [], neverAuto: true, macCommandAlways: { offered: false, readOnly: false, reason: 'service', key: 'mdfind' },
  ui: { id: 'approval.macNotReadOnly', values: { key: 'mdfind' } }
}

describe('fase comandi-mac: la card di comando_mac col meta nuovo', () => {
  it('livello 2 che si può concedere: «Altre scelte» con le due voci «Consenti sempre» (questo bot, tutti i bot) — niente «per questo turno»', () => {
    const tree = render([card({ input: { command: "ls ~/Documenti | sed -n '1,20p'" }, ...LIVELLO_2_NUOVO })])
    const c = byTestid(tree, 'card-approvazione')[0]!
    expect(byTestid(c, 'approval-altre-scelte')).toHaveLength(1)
    const voci = byTestid(c, 'approval-choice-always').concat(byTestid(c, 'approval-choice-always-all'))
    expect(voci.map(textOf)).toEqual(['Consenti sempre a Bot', 'Consenti sempre a tutti i bot'])
    expect(byTestid(c, 'approval-choice-turn')).toHaveLength(0)
    expect(textOf(c)).toContain('sed non è nell’elenco dei comandi di sola lettura sul Mac')
    // i bottoni di sempre restano
    expect(byTestid(c, 'approval-allow')).toHaveLength(1)
    expect(buttons(c).filter((b) => b === 'Rifiuta')).toHaveLength(1)
  })

  it('livello 2 che si può concedere: «Crea una regola» non c’è (la offriva solo la card di livello 1)', () => {
    const tree = render([card({ input: { command: "ls ~/Documenti | sed -n '1,20p'" }, ...LIVELLO_2_NUOVO })])
    expect(textOf(byTestid(tree, 'card-approvazione')[0]!)).not.toContain('Crea una regola')
  })

  it('mdfind (servizio del Mac): la voce «Consenti sempre» c’è, spenta, col motivo', () => {
    const tree = render([card({ input: { command: 'mdfind -onlyin ~/Documenti klima' }, ...MDFIND_NUOVO })])
    const c = byTestid(tree, 'card-approvazione')[0]!
    const voce = byTestid(c, 'approval-choice-always')[0]!
    expect(voce.attrs['aria-disabled'] === 'true' || voce.attrs['data-disabled'] !== undefined || voce.attrs.disabled !== undefined).toBe(true)
    expect(textOf(voce)).toContain('Consenti sempre a Bot')
    expect(textOf(voce)).toContain('mdfind usa un servizio del Mac: si concede una volta per volta.')
    expect(byTestid(c, 'approval-choice-always-all')).toHaveLength(0)
  })

  it('a request born in a routine offers only the consent that covers routines, each with its own id', async () => {
    const { approvalChoicesOf, approvalChoiceId } = await import('../lib/approval-app')
    const choices = approvalChoicesOf('comando_mac', { ...LIVELLO_2_NUOVO, unattended: true })
    expect(choices).toEqual([{ kind: 'always', scope: 'bot-routines' }, { kind: 'always', scope: 'all-routines' }])
    expect(choices.map(approvalChoiceId)).toEqual(['always-bot-routines', 'always-all-routines'])
  })

  it('il modello puro: col meta nuovo livello 1 e livello 2 offrono le due voci; senza «sempre» una voce spenta col motivo', async () => {
    const { approvalChoicesOf, approvalRuleOffered, grantDisplayName } = await import('../lib/approval-app')
    expect(approvalChoicesOf('comando_mac', LIVELLO_2_NUOVO)).toEqual([{ kind: 'always', scope: 'bot' }, { kind: 'always', scope: 'all' }])
    expect(approvalChoicesOf('comando_mac', { keys: ['ls', 'head'], macCommandAlways: { offered: true, readOnly: true } })).toEqual([
      { kind: 'turn' }, { kind: 'always', scope: 'bot' }, { kind: 'always', scope: 'all' }
    ])
    const mdfind = approvalChoicesOf('comando_mac', MDFIND_NUOVO)
    expect(mdfind.map((c) => [c.kind, c.disabled === true, c.scope])).toEqual([['always', true, 'bot']])
    expect(approvalRuleOffered('comando_mac', LIVELLO_2_NUOVO)).toBe(false)
    expect(approvalRuleOffered('comando_mac', { keys: ['ls'], macCommandAlways: { offered: true, readOnly: true } })).toBe(true)
    // CM-C: la concessione di comando_mac ha un nome leggibile, con la chiave del comando
    expect(grantDisplayName({ tool: 'comando_mac', target: 'git', scope: null }, 'it')).toBe('Comando sul Mac: git')
  })
})
