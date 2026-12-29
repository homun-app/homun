import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll } from './render-helper'
import { callsOf } from './render-helper-install'
import type { ApprovalsCenterRow, TranscriptEntry } from '../../../shared/types'

const capture = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => {
      capture.els.push({ type, props })
      return m.jsxDEV!(type, props, ...rest)
    }
  }
})
// A1 (fase approvazioni-chiare): il menu «Altre scelte ▾» si rende PASSANTE
// (come sidebar-row-menu), così trigger e voci si vedono nell'HTML statico
vi.mock('../components/ui/dropdown-menu', () => {
  const pass = (tag: string) => ({ children, ...rest }: { children?: unknown } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, ...rest }, children as never)
  return {
    DropdownMenu: pass('dropdown'),
    DropdownMenuTrigger: pass('dropdown-trigger'),
    DropdownMenuContent: pass('dropdown-content'),
    DropdownMenuItem: pass('dropdown-item'),
    DropdownMenuSeparator: pass('dropdown-sep'),
    DropdownMenuSub: pass('dropdown-sub'),
    DropdownMenuSubTrigger: pass('dropdown-sub-trigger'),
    DropdownMenuSubContent: pass('dropdown-sub-content'),
    DropdownMenuRadioGroup: pass('dropdown-radio-group'),
    DropdownMenuRadioItem: pass('dropdown-radio-item')
  }
})

const { ApprovalsCenter } = await import('../components/ApprovalsCenter')
const { visibleApprovalsRows } = await import('../lib/approvals-center')
const { useStore } = await import('../store')

const row = (over: Partial<ApprovalsCenterRow> = {}): ApprovalsCenterRow => ({
  agentId: 'a-turismo', agentName: 'Turismo', parentId: null, parentName: null, fromSubagent: false,
  botId: 'a-turismo', botName: 'Turismo', squad: { id: 1, name: 'Weekend Torino' },
  approvalId: 'ap-1', entryId: 1, tool: 'fill_credential', phrase: 'Compilare il modulo del Museo Egizio con nome ed email.',
  category: 'dati-tuoi', why: 'fisso', when: Date.now() - 120_000, isDraft: false, preview: null,
  ...over
})

const groups = () =>([
  { id: 1, name: 'Weekend Torino', description: '', createdBy: 'user', coordinatorId: 'a-turismo', members: [{ agentId: 'a-turismo', name: 'Turismo', coordinator: true }], createdAt: 1, lastMessageAt: null, autonomy: 'box' as const },
  { id: 2, name: 'Fatture marzo', description: '', createdBy: 'user', coordinatorId: 'a-solleciti', members: [{ agentId: 'a-solleciti', name: 'Solleciti', coordinator: true }], createdAt: 2, lastMessageAt: null, autonomy: 'box' as const }
])

function renderCenter(rows: ApprovalsCenterRow[], patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    approvalsAll: rows,
    approvalsSnoozed: {},
    approvalsOpen: true,
    approvalsFocusId: null,
    approvalsBannerCollapsed: false,
    groups: groups(),
    agents: [],
    entries: [],
    activeId: 'a-turismo',
    openGroupId: null,
    
    openLibraryId: null,
    approvalsQueueOpen: false,
    ...patch
  })
  return parseHtml(renderHtml(createElement(ApprovalsCenter)))
}

/** i bottoni resi col testid cercato */
const buttonsWithTestid = (testid: string) =>
  capture.els.filter((e) => e.type === 'button' && e.props['data-testid'] === testid)

beforeEach(() => {
  useStore.setState({ approvalsAll: [], approvalsSnoozed: {}, approvalsOpen: false, approvalsFocusId: null })
})

describe('A2: il centro «Da approvare» (tavola 4)', () => {
  it('shows the whole command when the sentence does not name it', () => {
    const command = 'ls ~/Documents\nrm -rf ~/Documents/old'
    const tree = renderCenter([row({ tool: 'comando_mac', phrase: 'Consentito solo in chat.', category: 'mac', why: null, meta: { input: { command } } })])
    expect(textOf(tree)).toContain(command.replace('\n', ' '))
  })

  it('testata, filtro con conteggi e la card intera di ogni richiesta, con «Apri la squadra»', () => {
    const rows = [
      row(),
      row({ agentId: 'a-alloggio', botId: 'a-alloggio', botName: 'Alloggio', fromSubagent: true, parentId: 'a-capo', parentName: 'Capo', agentName: 'Figlio', approvalId: 'ap-2', tool: 'browser_click', phrase: 'Cliccare «Verifica disponibilità».', category: 'sito-interattivo', why: 'revisore', when: Date.now() - 240_000, preview: { url: 'https://booking.example' }, meta: { squadId: 1 } }),
      row({ agentId: 'a-solleciti', agentName: 'Solleciti', botId: 'a-solleciti', botName: 'Solleciti', squad: { id: 2, name: 'Fatture marzo' }, approvalId: 'ap-3', tool: 'draft_external', phrase: 'Mandare il sollecito a Rossi Srl.', category: 'invio', why: null, when: Date.now() - 720_000, isDraft: true, preview: { to: 'amministrazione@rossi.example', subject: 'Fattura 214' } }),
      row({ agentId: 'a-ricerche', agentName: 'Ricerche', botId: 'a-ricerche', botName: 'Ricerche', squad: null, approvalId: 'ap-4', tool: 'fill_credential', phrase: 'Accedere a LinkedIn.', category: 'dati-tuoi', why: null, when: Date.now() - 3_600_000 })
    ]
    const tree = renderCenter(rows)
    expect(textOf(tree)).toContain('Da approvare')
    expect(findAll(tree, (n) => n.attrs['aria-label'] === '4 da approvare').length + findAll(tree, (n) => textOf(n) === '4').length).toBeGreaterThan(0)
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-filters')).toHaveLength(1)
    expect(findAll(tree, (n) => n.attrs['data-mock'] === 'dropdown-radio-item').map(textOf)).toEqual(['Ogni tipo', 'I tuoi dati (2)', 'Invii verso fuori (1)', 'Siti web (1)'])
    // every request, open in its turn
    const open = (id: string): ReturnType<typeof parseHtml> => findAll(renderCenter(rows, { approvalsFocusId: id }), (n) => n.tag === 'article')[0]!
    const has = (card: ReturnType<typeof parseHtml>, testid: string): number => findAll(card, (n) => n.attrs['data-testid'] === testid).length
    const team = (card: ReturnType<typeof parseHtml>): string[] => findAll(card, (n) => n.attrs.title === 'Apri la squadra').map(textOf)
    const [mine, site, draft, alone] = [open('ap-1'), open('ap-2'), open('ap-3'), open('ap-4')]
    expect([mine, site, draft, alone].map(team)).toEqual([['Weekend Torino'], ['Weekend Torino'], ['Fatture marzo'], []])
    expect(textOf(mine)).toContain('da 2 min')
    expect(textOf(alone)).toContain('La tua chat')
    // a helper of the bot, and why it comes to you
    expect(textOf(site)).toContain('tramite un sottoagente')
    expect(textOf(site)).toContain('Il revisore non è sicuro')
    expect(textOf(site)).toContain('booking.example')
    // to whom and about what, in the card
    expect(textOf(draft)).toContain('amministrazione@rossi.example')
    expect(textOf(draft)).toContain('Fattura 214')
    expect([mine, site, draft, alone].map((c) => has(c, 'approval-allow-once'))).toEqual([1, 1, 0, 1])
    // what always asks and the drafts have no other choices
    expect([mine, site, draft, alone].map((c) => has(c, 'approval-altre-scelte'))).toEqual([0, 1, 0, 1])
    expect([mine, site, draft, alone].map((c) => has(c, 'approval-deny') + has(c, 'approval-snooze'))).toEqual([2, 2, 2, 2])
    expect(has(draft, 'approval-draft-send') + has(draft, 'approval-draft-edit')).toBe(2)
  })

  it('distingue un file nuovo da una sostituzione sul Mac e mantiene l’avviso sul Cestino', () => {
    const file = (replacing: boolean) => renderCenter([row({
      tool: 'scrivi_file', category: 'mac', phrase: 'scrivi_file: ~/Ordini/nota.md (21 byte)',
      meta: { ui: { id: 'card.fileWrite' }, fileWrite: { shortPath: '~/Ordini/nota.md', size: 21, replacing } }
    })])
    const created = textOf(file(false))
    expect(created).toContain('Turismo vuole salvare un file sul tuo Mac')
    expect(created).toContain('nota.mdFile nuovo, nella cartella ~ › Ordini. 21 byte')
    expect(created).not.toContain('Cestino')
    const replaced = file(true)
    const warning = findAll(replaced, (n) => n.text.includes('Cestino'))[0]!
    expect(textOf(warning)).toContain('Sostituisce il file che c’è nella cartella ~ › Ordini. Quello vecchio va nel Cestino.')
    expect(textOf(replaced)).not.toContain('File nuovo')
    expect(findAll(replaced, (n) => n.attrs['data-testid'] === 'approval-altre-scelte')).toHaveLength(0)
  })

  it('mostra destinatario, oggetto, corpo e avviso prima dei comandi e lascia bloccato l’invio senza collegamento', () => {
    const message = { type: 'draft', channel: 'email', to: 'ordini@example.org', subject: 'Farina', body: 'Dodici sacchi' }
    const tree = renderCenter([row({
      isDraft: true, tool: 'draft_external', category: 'invio', phrase: message.subject,
      preview: { to: message.to, subject: message.subject }, meta: { message, readExternal: true }
    })])
    const card = findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-center-card')[0]!
    const said = textOf(card)
    const order = ['Turismo vuole inviare un’e-mail', 'ordini@example.org', 'Farina', 'Dodici sacchi', 'Prima di chiedere, Turismo ha letto una pagina esterna. Controlla che sia davvero ciò che vuoi.', 'Invia', 'Modifica', 'Rifiuta', 'Rimanda'].map((x) => said.lastIndexOf(x))
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((x, y) => x - y))
    const send = findAll(card, (n) => n.attrs['data-testid'] === 'approval-draft-send')[0]!
    expect(send.attrs.disabled).toBeDefined()
    expect(findAll(card, (n) => n.attrs['data-testid'] === 'approval-allow-once')).toHaveLength(0)
  })

  it('says what else a draft sends, and the characters that do not show', () => {
    const message = { type: 'draft', channel: 'email', to: 'ordini@example.org', body: 'Dodici\u200b sacchi', extraArgs: [{ key: 'bcc', value: 'altri@example.org' }] }
    const card = renderCenter([row({ isDraft: true, tool: 'draft_external', category: 'invio', meta: { message } })])
    expect(textOf(card)).toMatch(/bcc:\s*altri@example.org/)
    expect(textOf(card)).toContain('\\u{200b}')
  })

  it('NESSUN bottone «approva tutto» nel DOM', () => {
    const rows = [row(), row({ approvalId: 'ap-2' }), row({ approvalId: 'ap-3' })]
    const tree = renderCenter(rows)
    const all = findAll(tree, (n) => n.tag === 'button')
    for (const b of all) {
      const label = [textOf(b), b.attrs['aria-label'] ?? '', b.attrs.title ?? ''].join(' ').toLowerCase()
      expect(label).not.toContain('approva tutto')
      expect(label).not.toContain('approve all')
    }
  })

  it('il centro decide una richiesta e la card nella chat del bot passa a decisa', () => {
    const approvalEntry: TranscriptEntry = {
      id: 9, agentId: 'a-turismo', kind: 'approval', role: 'system',
      content: 'Compilare il modulo del Museo Egizio con nome ed email.',
      meta: { approvalId: 'ap-1', tool: 'fill_credential', status: 'pending' }, createdAt: 1
    }
    renderCenter([row()], { entries: [approvalEntry] })
    const btn = buttonsWithTestid('approval-allow-once')[0]
    expect(btn).toBeTruthy()
    ;(btn!.props.onClick as () => void)()
    const calls = callsOf('resolveApproval')
    expect(calls[calls.length - 1]!.args).toEqual(['a-turismo', 'ap-1', 'allow', 'once', 'center'])
    // la card nella chat del bot passa a decisa (l'ottimistico di oggi)
    const en = useStore.getState().entries.find((e) => e.meta?.approvalId === 'ap-1')
    expect(en?.meta?.status).toBe('allowed')
  })

  it('«Rimanda»: la toglie dalla vista (solo dalla vista) e dopo 1 ora torna', () => {
    const rows = [row(), row({ approvalId: 'ap-2' })]
    renderCenter(rows)
    const btn = buttonsWithTestid('approval-snooze')[0]
    ;(btn!.props.onClick as () => void)()
    // lo stato finisce in un setting
    const set = callsOf('settingsSet').find((c) => c.args[0] === 'approvals.snoozed')
    expect(set).toBeTruthy()
    const snoozed = set!.args[1] as Record<string, number>
    expect(Object.keys(snoozed)).toEqual(['ap-1'])
    const now = Date.now()
    // sparita dalla vista, NON dalle richieste
    expect(visibleApprovalsRows(rows, snoozed, now)).toHaveLength(1)
    expect(rows).toHaveLength(2)
    // dopo 1 ora torna
    expect(visibleApprovalsRows(rows, snoozed, now + 3_600_000 + 1)).toHaveLength(2)
  })

  it('one request is open, the most urgent; the others are rows and a click opens one of them in its place', () => {
    const rows = [
      row({ when: Date.now() - 60_000 }),
      row({ approvalId: 'ap-b', phrase: 'La più vecchia.', when: Date.now() - 900_000 }),
      row({ agentId: 'a-solo', botId: 'a-solo', botName: 'Solo', squad: null, approvalId: 'ap-c', tool: 'browser_click', category: 'sito-interattivo', when: Date.now() - 300_000 })
    ]
    const cards = (tree: ReturnType<typeof parseHtml>): string[] => findAll(tree, (n) => n.tag === 'article').map((n) => n.attrs['data-approval-id']!)
    const waiting = (tree: ReturnType<typeof parseHtml>): string => textOf(findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-next')[0]!)
    const tree = renderCenter(rows)
    expect(cards(tree)).toEqual(['ap-b'])
    expect(waiting(tree)).toContain('Solo')
    expect(waiting(tree)).toContain('La tua chat')
    expect(waiting(tree)).toContain('5 min')
    const others = findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-next-row').map((n) => n.attrs['data-id'])
    expect(others).toHaveLength(2)
    expect(others).not.toContain('ap-b')
    expect(cards(renderCenter(rows, { approvalsFocusId: 'ap-c' }))).toEqual(['ap-c'])
    // the one it was opened for is gone: the most urgent comes back
    expect(cards(renderCenter(rows, { approvalsFocusId: 'ap-gone' }))).toEqual(['ap-b'])
  })

  it('l\'evento open-approvals (il click sulla notifica) apre il centro su quella richiesta', async () => {
    const { useStore: st } = await import('../store')
    // il gestore dell'evento lo registra init(); qui si chiama direttamente
    // l'azione che il case 'open-approvals' usa, con l'evento simulato
    st.setState({ approvalsOpen: false, approvalsFocusId: null, openLibraryId: '' })
    st.getState().setApprovalsOpen(true, 'ap-9')
    expect(st.getState().approvalsOpen).toBe(true)
    expect(st.getState().approvalsFocusId).toBe('ap-9')
    expect(st.getState().openLibraryId).toBeNull()
  })

  it('0 richieste: il messaggio vuoto, nessun gruppo', () => {
    const tree = renderCenter([])
    const text = textOf(tree)
    expect(text).toContain('Niente da approvare')
    expect(text).toContain('Quando un bot avrà bisogno del tuo sì, lo trovi qui.')
    expect(text).toContain('Guarda le già decise')
    expect(findAll(tree, (n) => n.tag === 'article')).toHaveLength(0)
    expect(text).not.toContain('Apri la squadra')
  })
})
