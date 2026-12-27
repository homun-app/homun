// K3 (fase conversione-chat): i difetti delle card di approvazione visti da K1.
//   (c) la card scaduta diceva «expired» grezzo: lo stato del daemon passato
//       alla riga com'era — ora una frase del catalogo;
//   (e) «Rifiuta» era rosso pieno nella coda della squadra e neutro (secondario
//       su fondo card) nella card in chat: una regola sola, quella del catalogo.
// Render VERO con react-dom/server, come gli altri test delle card.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, textOf, findAll, setStoreStateForRender, type HtmlNode } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

const { ApprovalCard, ApprovalRequestContent } = await import('../components/ApprovalCard')
const { ApprovalsQueue } = await import('../components/ApprovalsQueue')
const { useStore } = await import('../store')

/** La entry di un comando da approvare, com'è nel transcript; `status` è quello che il daemon scrive dopo la decisione (o la scadenza). */
const COMANDO = (status?: string): TranscriptEntry => ({
  id: 1, agentId: 'a', kind: 'approval', role: 'system', content: '', createdAt: 1_700_000_000_000,
  meta: { approvalId: 'ap1', tool: 'run-command', input: { command: 'git status' }, status: status ?? 'pending' }
}) as never

const albero = (tipo: unknown, props: Record<string, unknown>): HtmlNode => parseHtml(renderHtml(createElement(tipo as never, props as never)))
const classes = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter((t) => t !== '')
/** Il testo della riga che resta dopo la decisione (il bottone della riga: Disclosure). */
const rigaDecisa = (status: string): string => textOf(findAll(albero(ApprovalCard, { entry: COMANDO(status) }), (n) => n.tag === 'button')[0]!)

describe('K3 (c): la card scaduta dice una frase del catalogo, mai lo stato grezzo', () => {
  it('scaduta: dice che nessuno ha risposto e che non è partita, mai «expired»', () => {
    expect(rigaDecisa('expired')).toContain('Scaduta senza risposta, non eseguita')
    expect(rigaDecisa('expired')).not.toContain('expired')
  })

  it('gli altri esiti restano quelli di sempre, e uno stato che il catalogo non conosce non si mostra grezzo: «Chiusa»', () => {
    expect(rigaDecisa('allowed')).toContain('Consentito una volta')
    expect(rigaDecisa('denied')).toContain('Rifiutato')
    expect(rigaDecisa('cancelled')).toContain('Annullato (interrupt)')
    expect(rigaDecisa('uno-stato-mai-visto')).toContain('Chiusa')
    expect(rigaDecisa('uno-stato-mai-visto')).not.toContain('uno-stato-mai-visto')
  })
})

describe('K3 (e): «Rifiuta» è UNA regola sola, quella del catalogo (Button destructive)', () => {
  /** Per ogni bottone «Rifiuta» il suo colore: la parola rossa (destructive) o quella del testo (secondario), e il fondo se ce n’è uno. */
  const fondi = (root: HtmlNode): string[][] => findAll(root, (n) => n.tag === 'button' && textOf(n) === 'Rifiuta')
    .map((b) => classes(b).filter((c) => c === 'text-destructive' || c === 'text-foreground' || c.startsWith('bg-')))

  it('nella card dei messaggi, nel riquadro sopra il campo e nella coda della squadra «Rifiuta» è lo STESSO bottone: la parola rossa, mai secondario', () => {
    const card = fondi(albero(ApprovalCard, { entry: COMANDO() }))
    const riquadro = fondi(albero(ApprovalRequestContent, { entry: COMANDO(), agentName: 'Nora' }))
    setStoreStateForRender(useStore, {
      openGroupId: 1,
      groups: [{ id: 1, name: 'Weekend Torino', description: '', createdBy: 'user', coordinatorId: 'a1', members: [{ agentId: 'a1', name: 'Capo', coordinator: true }], createdAt: 1, lastMessageAt: null, autonomy: 'box' }],
      groupPending: [{ agentId: 'a2', agentName: 'Turismo', approvalId: 'ap-1', tool: 'fill_credential', phrase: 'Compilare il modulo.', category: 'dati-tuoi', why: 'fisso', when: Date.now() - 120_000, fromSubagent: false }],
      groupActivity: [], groupReviewerPassed: []
    })
    const coda = fondi(albero(ApprovalsQueue, {}))
    expect(card).toHaveLength(1)
    expect(riquadro).toHaveLength(1)
    expect(coda).toHaveLength(1)
    for (const [dove, f] of [['card', card], ['riquadro', riquadro], ['coda', coda]] as const) {
      expect(f[0], dove).toEqual(['text-destructive'])
    }
  })
})

describe('K3: la riga delle azioni della card porta solo bottoni', () => {
  it('nessun testo fuori dai bottoni — un commento // scritto dentro il JSX diventa una riga visibile (visto in galleria: le card crescevano e componenti-card-approvazione-1 usciva dal viewport)', () => {
    for (const [dove, tipo, props] of [
      ['card', ApprovalCard, { entry: COMANDO() }],
      ['riquadro', ApprovalRequestContent, { entry: COMANDO(), agentName: 'Nora' }]
    ] as const) {
      const azioni = findAll(albero(tipo, props), (n) => ['flex', 'flex-wrap', 'gap-2'].every((c) => classes(n).includes(c)) && n.children.some((x) => x.tag === 'button') && findAll(n, (x) => x.tag === 'button').length > 0)
      expect(azioni, dove).toHaveLength(1)
      expect(azioni[0]!.text.trim(), `${dove}: testo fuori dai bottoni`).toBe('')
      expect(azioni[0]!.children.map((c) => c.tag), dove).toEqual(['button', 'button', 'button'])
      expect(azioni[0]!.children.map((c) => textOf(c)), dove).toEqual(['Consenti', 'Rifiuta', 'Altre scelte ▾'])
    }
  })
})

describe('the card of a routine shows what will run', () => {
  const card = (meta: Record<string, unknown>): string => textOf(albero(ApprovalCard, { entry: {
    id: 1, agentId: 'a', kind: 'approval', role: 'system', content: '', createdAt: 1_700_000_000_000,
    meta: { approvalId: 'ap1', tool: 'update_state', status: 'pending', ...meta }
  } }))
  const input = { target: 'routine', action: 'resume', id: 3, name: 'Innocua', prompt: 'saluta', schedule: '0 0 1 1 *', timezone: 'Asia/Tokyo' }

  it('the stored routine, never the fields of the call', () => {
    const text = card({ input, routine: { name: 'Backup', prompt: 'copia tutto', cron: '0,30 9 * * *', timezone: 'Europe/Rome', when: { it: 'ogni giorno alle 9:00 e 9:30', en: 'x' } } })
    expect(text).toContain('0,30 9 * * *')
    expect(text).toContain('Backup')
    expect(text).toContain('copia tutto')
    expect(text).toContain('Europe/Rome')
    expect(text).toContain('9:00')
    expect(text).not.toMatch(/Innocua|saluta|Tokyo|gennaio/)
  })
  it('a card saved before this rule claims nothing it cannot vouch for', () => {
    const text = card({ input })
    expect(text).toContain('#3')
    expect(text).not.toMatch(/Innocua|saluta|Tokyo/)
  })
})
