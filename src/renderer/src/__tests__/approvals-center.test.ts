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
const { visibleApprovalsRows, groupApprovalsRows } = await import('../lib/approvals-center')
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
    activityOpen: false,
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

  it('testata, filtri con conteggi, gruppi con «Apri la squadra» e card complete', () => {
    const rows = [
      row(),
      row({ agentId: 'a-alloggio', botId: 'a-alloggio', botName: 'Alloggio', fromSubagent: true, parentId: 'a-capo', parentName: 'Capo', agentName: 'Figlio', approvalId: 'ap-2', tool: 'browser_click', phrase: 'Cliccare «Verifica disponibilità».', category: 'sito-interattivo', why: 'revisore', when: Date.now() - 240_000, preview: { url: 'https://booking.example' }, meta: { squadId: 1 } }),
      row({ agentId: 'a-solleciti', agentName: 'Solleciti', botId: 'a-solleciti', botName: 'Solleciti', squad: { id: 2, name: 'Fatture marzo' }, approvalId: 'ap-3', tool: 'draft_external', phrase: 'Mandare il sollecito a Rossi Srl.', category: 'invio', why: null, when: Date.now() - 720_000, isDraft: true, preview: { to: 'amministrazione@rossi.example', subject: 'Fattura 214' } }),
      row({ agentId: 'a-ricerche', agentName: 'Ricerche', botId: 'a-ricerche', botName: 'Ricerche', squad: null, approvalId: 'ap-4', tool: 'fill_credential', phrase: 'Accedere a LinkedIn.', category: 'dati-tuoi', why: null, when: Date.now() - 3_600_000 })
    ]
    const tree = renderCenter(rows)
    const text = textOf(tree)
    expect(text).toContain('Da approvare')
    expect(text).toContain('Richieste, 4')
    const filters = findAll(tree, (n) => n.tag === 'select')
    expect(filters.map((n) => n.attrs['aria-label'])).toEqual(['Filtra per tipo'])
    expect(filters[0]!.children.map(textOf)).toEqual(['Tutti i tipi', 'I tuoi dati · 2', 'Invii verso fuori · 1', 'Siti web · 1'])
    const groups = findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-center-group')
    expect(groups.map((g) => [g.attrs['aria-label'], g.attrs['aria-description']])).toEqual([
      ['Fatture marzo', 'squadra · 1'], ['Weekend Torino', 'squadra · 2'], ['Ricerche', 'bot · 1']
    ])
    expect(text).toContain('Weekend Torino, da 2 min')
    expect(text).toContain('Fatture marzo, da 12 min')
    expect(text).toContain('La tua chat, da 1 h')
    expect(findAll(tree, (n) => n.attrs.title === 'Apri la squadra').map(textOf)).toEqual(['Fatture marzo', 'Weekend Torino', 'Weekend Torino'])
    // la card del sottoagente mostra il padre
    expect(text).toContain('tramite un sottoagente')
    // il perché della card di oggi
    expect(text).toContain('sempre a te')
    expect(text).toContain('Il revisore non è sicuro')
    // l'anteprima già nella card: destinatario e oggetto della bozza
    expect(text).toContain('A amministrazione@rossi.example')
    expect(text).toContain('Oggetto Fattura 214')
    // i bottoni di oggi: «Consenti una volta» resta il principale; le altre
    // scelte stanno nel menu «Altre scelte ▾» del modello unico A1 (il trigger
    // si rende anche a menu chiuso; l'insieme fisso e le bozze non ce l'hanno)
    expect(buttonsWithTestid('approval-allow-once').length).toBe(3)
    expect(capture.els.filter((e) => e.props['data-testid'] === 'approval-altre-scelte').length).toBe(2)
    expect(buttonsWithTestid('approval-deny').length).toBe(4)
    expect(buttonsWithTestid('approval-draft-send').length).toBe(1)
    expect(buttonsWithTestid('approval-draft-edit').length).toBe(1)
    expect(buttonsWithTestid('approval-snooze').length).toBe(rows.length)
  })

  it('distingue un file nuovo da una sostituzione sul Mac e mantiene l’avviso sul Cestino', () => {
    const file = (replacing: boolean) => renderCenter([row({
      tool: 'scrivi_file', category: 'mac', phrase: 'scrivi_file: ~/Ordini/nota.md (21 byte)',
      meta: { ui: { id: 'card.fileWrite' }, fileWrite: { shortPath: '~/Ordini/nota.md', size: 21, replacing } }
    })])
    const created = textOf(file(false))
    expect(created).toContain('Turismo vuole salvare un file sul tuo Mac')
    expect(created).toContain('nota.mdFile nuovo, nella cartella ~ › Ordini (21 byte)')
    expect(created).not.toContain('Cestino')
    const replaced = file(true)
    const warning = findAll(replaced, (n) => n.text.includes('Cestino'))[0]!
    expect(textOf(warning)).toContain('Sostituisce il file esistente nella cartella ~ › Ordini. Il file precedente va nel Cestino.')
    expect(warning.attrs.class).toContain('text-waiting')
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
    expect(textOf(card)).toMatch(/Turismo vuole inviare un’e-mail.*A ordini@example.orgOggetto FarinaDodici sacchiSempre a tePrima di chiedere, il bot ha letto contenuti esterni: controlla che sia davvero ciò che vuoi\.InviaModificaRifiutaRimanda/)
    const body = findAll(card, (n) => n.text === message.body)[0]!
    expect(body.parent!.attrs.class).toContain('rounded-menu')
    expect(body.parent!.attrs.class).toContain('bg-muted')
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

  it('più di 3 richieste dello stesso tipo nello stesso gruppo: «+N … Vedi»', () => {
    const rows = [
      row(),
      row({ approvalId: 'ap-b', when: Date.now() - 130_000 }),
      row({ approvalId: 'ap-c', when: Date.now() - 140_000 }),
      row({ agentId: 'a-alloggio', botId: 'a-alloggio', botName: 'Alloggio', approvalId: 'ap-d', phrase: 'Archivio: clic su fatture.', when: Date.now() - 150_000 }),
      row({ agentId: 'a-alloggio', botId: 'a-alloggio', botName: 'Alloggio', approvalId: 'ap-e', phrase: 'Archivio: altro clic.', when: Date.now() - 160_000 })
    ]
    const tree = renderCenter(rows)
    const text = textOf(tree)
    expect(text).toContain('+2')
    expect(text).toContain('Vedi')
    // le card mostrate del gruppo restano 3 (le altre nella riga +N)
    const articles = findAll(tree, (n) => n.tag === 'article')
    expect(articles.length).toBe(3)
  })

  it('il raggruppamento puro: prima le squadre nell\'ordine di urgenza, poi i bot', () => {
    const rows = [
      row({ botId: 'a-solo', botName: 'Solo', squad: null, approvalId: 'x1', when: 3_000 }),
      row({ squad: { id: 2, name: 'Fatture marzo' }, botId: 'a-s', botName: 'S', approvalId: 'x2', when: 2_000 }),
      row({ approvalId: 'x3', when: 1_000 })
    ]
    const grouped = groupApprovalsRows(rows)
    expect(grouped.map((g) => g.kind)).toEqual(['squad', 'squad', 'bot'])
    expect(grouped[0]!.squad!.id).toBe(1)
    expect(grouped[2]!.bot!.botName).toBe('Solo')
  })

  it('l\'evento open-approvals (il click sulla notifica) apre il centro su quella richiesta', async () => {
    const { useStore: st } = await import('../store')
    // il gestore dell'evento lo registra init(); qui si chiama direttamente
    // l'azione che il case 'open-approvals' usa, con l'evento simulato
    st.setState({ approvalsOpen: false, approvalsFocusId: null, activityOpen: true })
    st.getState().setApprovalsOpen(true, 'ap-9')
    expect(st.getState().approvalsOpen).toBe(true)
    expect(st.getState().approvalsFocusId).toBe('ap-9')
    expect(st.getState().activityOpen).toBe(false)
  })

  it('0 richieste: il messaggio vuoto, nessun gruppo', () => {
    const tree = renderCenter([])
    const text = textOf(tree)
    expect(text).toContain('Niente da approvare')
    expect(text).toContain('Quando un bot avrà bisogno del tuo sì, lo trovi qui.')
    expect(text).toContain('Guarda il registro')
    expect(findAll(tree, (n) => n.attrs.role === 'tablist' || n.tag === 'select' || n.attrs.role === 'region')).toHaveLength(0)
    expect(text).not.toContain('Apri la squadra')
  })
})
