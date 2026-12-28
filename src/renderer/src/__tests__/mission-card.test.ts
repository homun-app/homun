// The missions of a team in the chat (approved mockups of 27 December 2026): the form, the plan to confirm, the delivery.
import { callsOf, fakeApiCalls, stubApiMethod } from './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { MissionInfo } from '../../../shared/types/groups'
import { findAll, parseHtml, renderHtml, setStoreStateForRender, textOf, type HtmlNode } from './render-helper'

const capture = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { capture.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { MissionCard, StartMission, planSteps } = await import('../components/TeamMission')
const { useStore } = await import('../store')

// The words of a button from the props the JSX runtime saw: a string, a list, or an element («Avvia» inside <Trans>).
const words = (value: unknown): string => typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(words).join('')
    : value && typeof value === 'object' && 'props' in (value as object) ? phrase((value as { props: { children?: unknown } }).props) : ''
/** The words of a <Trans> (its message with the values in place) or of what it wraps. */
const phrase = (props: { children?: unknown; message?: string; values?: Record<string, unknown> }): string => props.message === undefined ? words(props.children)
  : props.message.replace(/\{(\w+)\}/g, (_match, key: string) => String(props.values?.[key] ?? ''))
const button = (label: string): Record<string, unknown> => capture.els.find((p) => p['data-slot'] === 'button' && words(p.children) === label)!
const click = (label: string): void => { (button(label).onClick as () => void)() }
/** The buttons as the page shows them, in order. */
/** The buttons as the page shows them, in order (the switches are not words). */
const buttons = (tree: HtmlNode): string[] => findAll(tree, (n) => n.tag === 'button' && n.attrs.role !== 'switch').map(textOf)
/** The signs of the rows: a span in that tone around an icon (the Tag of the state has no icon). */
const withSign = (tree: HtmlNode, tone: string): number => findAll(tree, (n) => n.tag === 'span' && (n.attrs.class ?? '').split(' ').includes(tone) && findAll(n, (c) => c.tag === 'svg').length > 0).length
const proofs = (tree: HtmlNode): HtmlNode[] => findAll(tree, (n) => n.tag === 'details' && textOf(n.children[0] ?? tree) === 'Prove')

let root = 100
const info = (more: Partial<MissionInfo>): MissionInfo => ({
  root: ++root, coordinator: 'capo', version: root + 1, previous: null, plan: null, feedback: null,
  criteria: ['Ogni prezzo ha la sua fonte', 'Consegna entro il 7 gennaio'],
  charges: [], escalations: [], delegations: [], decisions: [], requiredDecisions: [null, null], needsInspection: false, correctionsLeft: 3,
  quality: null, sources: [], citation: null, excerpt: null, citationMissing: false, excerptMissing: false, document: null, specialistCount: 2,
  reviewedCriteria: null, revisionTargets: null, comparison: null, cost: 0.12, calls: 0, unknown: 0, result: null, ...more
}) as MissionInfo
const OBJECTIVE = 'Scegli i fornitori di gennaio e prepara gli ordini.'
const PLAN = '1. Confrontare i tre listini. 2. Controllare i prezzi sui siti. 3. Preparare i due ordini.'
const DELIVERY = 'Finito: farina da Rossi, olio da Bianchi.'
const members = (id: string) => ({ capo: 'Capo', conti: 'Conti' })[id]
const show = (mission: MissionInfo): HtmlNode => {
  capture.els.length = 0
  return parseHtml(renderHtml(createElement(MissionCard, { group: 1, objective: OBJECTIVE, info: mission, owner: 'Capo', memberName: members })))
}
const form = (setOpen: (open: boolean) => void = () => undefined, done: () => void = () => undefined): HtmlNode => {
  capture.els.length = 0
  return parseHtml(renderHtml(createElement(StartMission, { group: 3, hasSpecialists: true, objective: OBJECTIVE, open: true, setOpen, done })))
}
const at = (tree: HtmlNode, testId: string): HtmlNode | undefined => findAll(tree, (n) => n.attrs['data-testid'] === testId)[0]
/** What each row of the delivery says on its right. */
const states = (tree: HtmlNode): string[] => findAll(tree, (n) => n.attrs['data-slot'] === 'step-line').map((n) => textOf(n.children.at(-1)!))
/** Each label comes after the one before it. */
const order = (tree: HtmlNode, ...labels: string[]): void => {
  const all = textOf(tree)
  let from = 0
  for (const label of labels) {
    const found = all.indexOf(label, from)
    expect(found, `«${label}» in ordine`).toBeGreaterThan(from - 1)
    from = found + label.length
  }
}

beforeEach(() => {
  capture.els.length = 0
  fakeApiCalls.length = 0
  setStoreStateForRender(useStore, { providers: [] } as never)
  stubApiMethod('groupMission', () => undefined)
})

describe('the steps of a plan', () => {
  it('splits the numbered plan of the coordinator, on one line or on many, and keeps its words', () => {
    expect(planSteps(PLAN).map((s) => [s.number, s.text])).toEqual([
      [true, 'Confrontare i tre listini.'], [true, 'Controllare i prezzi sui siti.'], [true, 'Preparare i due ordini.']
    ])
    expect(planSteps('1) Leggi il verbale\n   a) cerca i nomi\n2) Elenca le decisioni.').map((s) => s.text)).toEqual(['Leggi il verbale\n   a) cerca i nomi', 'Elenca le decisioni.'])
    expect(planSteps('1. Solo passo.')).toEqual([{ number: true, text: 'Solo passo.' }])
  })
  it('leaves alone a plan that is not a numbered list: a number quoted inside a sentence never splits it', () => {
    expect(planSteps('Leggi il brief e calcola il totale.')).toEqual([{ number: false, text: 'Leggi il brief e calcola il totale.' }])
    expect(planSteps('Hai 2 opzioni. 1. A 2. B')).toEqual([{ number: false, text: 'Hai 2 opzioni. 1. A 2. B' }])
    expect(planSteps('1. A\n1. A di nuovo')).toEqual([{ number: true, text: 'A\n1. A di nuovo' }])
    expect(planSteps('')).toEqual([{ number: false, text: '' }])
  })
})

describe('the form that starts a mission', () => {
  it('asks the two things of the mockup, keeps the rest behind «Altre scelte» closed, and closes with the cost, «Annulla» and «Chiedi un piano»', () => {
    const tree = form()
    order(tree, 'Affida una missione alla squadra', 'Cosa deve ottenere', 'Cosa va verificato alla fine', 'Altre scelte', 'Il piano lo scrive il coordinatore', 'Annulla', 'Chiedi un piano')
    expect(at(tree, 'mission-objective')!.text).toBe(OBJECTIVE)
    expect(at(tree, 'mission-criteria')!.attrs.placeholder).toBe('Una cosa per riga. Es. Indica la fonte di ogni prezzo')
    const more = findAll(tree, (n) => n.tag === 'details')[0]!
    expect(more.attrs.open).toBeUndefined()
    for (const kept of ['Piano di lavoro (facoltativo)', 'Fonte da citare (facoltativa)', 'Consenti turni agli altri membri attuali della squadra', 'Restano valide le autorizzazioni della squadra']) expect(textOf(more)).toContain(kept)
    expect(buttons(tree)).toEqual(['Avvia missione', 'Annulla', 'Chiedi un piano'])
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs.role !== 'switch' && n.attrs.class.includes('bg-primary')).map(textOf)).toEqual(['Chiedi un piano'])
    expect(button('Chiedi un piano')['disabled']).toBe(true)
    expect(button('Avvia missione')['disabled']).toBe(true)
  })
  it('asks the plan to the coordinator with the words of the form, then closes it', async () => {
    const close = vi.fn(); const done = vi.fn()
    form(close, done)
    click('Chiedi un piano')
    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce())
    expect(callsOf('groupMission').at(-1)!.args[1]).toMatchObject({ action: 'propose', objective: OBJECTIVE, allowSpecialists: true, sources: [] })
    expect(callsOf('groupMission').at(-1)!.args[1]).not.toHaveProperty('plan')
    expect(close).toHaveBeenCalledWith(false)
  })
  it('«Annulla» closes the form without asking anything', () => {
    const close = vi.fn()
    form(close)
    click('Annulla')
    expect(close).toHaveBeenCalledWith(false)
    expect(callsOf('groupMission')).toHaveLength(0)
  })
})

describe('the plan to confirm', () => {
  it('shows «Ecco il piano» with its steps numbered, what is checked at the end, and «Avvia», «Modifica», «Annulla»', () => {
    const tree = show(info({ state: 'plan-review', plan: PLAN }))
    order(tree, OBJECTIVE, 'Ecco il piano', 'Piano da confermare', 'Confrontare i tre listini.', 'Controllare i prezzi sui siti.', 'Preparare i due ordini.',
      'Alla fine controllo:', '1. Ogni prezzo ha la sua fonte', '2. Consegna entro il 7 gennaio', 'Avvia', 'Modifica', 'Annulla')
    expect(textOf(tree)).not.toContain('Puoi modificare')
    expect(textOf(tree)).not.toContain('Conferma e avvia')
    expect(at(tree, 'mission-plan')).toBeUndefined()
    expect(buttons(tree)).toEqual(['Avvia', 'Modifica', 'Annulla'])
    expect(findAll(at(tree, 'team-mission')!, (n) => n.tag === 'span' && /^\d$/.test(textOf(n))).map(textOf)).toEqual(['1', '2', '3'])
  })
  it('without a plan from the coordinator opens the field to write it, and cannot confirm an empty one', () => {
    const tree = show(info({ state: 'plan-review', plan: null }))
    expect(textOf(tree)).toContain('Il coordinatore non ha prodotto un piano. Scrivi i passaggi oppure annulla la missione.')
    expect(at(tree, 'mission-plan')).toBeDefined()
    expect(buttons(tree)).toEqual(['Avvia', 'Annulla'])
    expect(button('Avvia')['disabled']).toBe(true)
  })
  it('confirms the plan written in the field with «Avvia»', async () => {
    show(info({ state: 'plan-review', plan: null }))
    click('Avvia')
    await vi.waitFor(() => expect(callsOf('groupMission')).toHaveLength(1))
    expect(callsOf('groupMission')[0]!.args[1]).toMatchObject({ action: 'confirm-plan', plan: '' })
  })
  it('a plan the engine cannot verify says so and leaves only «Annulla»', () => {
    const tree = show(info({ state: 'plan-review', plan: PLAN, unboundPlan: true }))
    expect(textOf(tree)).toContain('Modello del piano non verificabile.')
    expect(textOf(tree)).not.toContain('Ecco il piano')
    expect(buttons(tree)).toEqual(['Annulla'])
  })
})

describe('the delivery', () => {
  const review = (more: Partial<MissionInfo>): HtmlNode => show(info({ state: 'review', result: DELIVERY, ...more }))
  it('says «Cosa è stato verificato» and never «Verificato» when nobody confirmed a check', () => {
    const tree = review({})
    order(tree, OBJECTIVE, DELIVERY, 'Cosa è stato verificato', 'Ogni prezzo ha la sua fonte', 'Da verificare', 'Consegna entro il 7 gennaio', 'Da verificare', 'Dettagli', 'Annulla missione', 'Verifica tu', 'Contesta')
    expect(states(tree)).toEqual(['Da verificare', 'Da verificare'])
    expect(withSign(tree, 'text-primary')).toBe(0)
    expect(buttons(tree)).toEqual(['Annulla missione', 'Verifica tu', 'Contesta'])
    expect(textOf(tree)).not.toContain('Accetta consegna')
  })
  it('a check the local revision doubts about is «Da guardare» in amber, with the reason under the eyes; its support is a proof behind «Prove»', () => {
    const tree = review({ quality: { mode: 'model', checks: [
      { criterion: 0, status: 'supported', evidence: 'Farina 00', reason: 'Il prezzo è nel listino.' },
      { criterion: 1, status: 'uncertain', evidence: '', reason: 'La data non è scritta.' }
    ] } })
    expect(states(tree)).toEqual(['Da verificare', 'Da guardare'])
    expect(withSign(tree, 'text-waiting')).toBe(1)
    expect(textOf(tree)).toContain('Riscontro incerto')
    expect(textOf(tree)).toContain('La data non è scritta.')
    expect(proofs(tree)).toHaveLength(2)
    expect(proofs(tree)[0]!.attrs.open).toBeUndefined()
    expect(textOf(proofs(tree)[0]!)).toContain('Riscontro trovato')
  })
  it('says «Verificato» only for what the person confirmed before a correction, and keeps the request of correction under the words', () => {
    const tree = show(info({ state: 'revised', result: DELIVERY, reviewedCriteria: [true, false], revisionTargets: [1] }))
    expect(states(tree)).toEqual(['Verificato', 'Da verificare'])
    expect(withSign(tree, 'text-primary')).toBe(1)
    expect(textOf(tree)).toContain('Correzione richiesta')
    expect(buttons(tree)).toEqual([])
  })
  it('an accepted delivery has every check verified and no command left', () => {
    const tree = show(info({ state: 'accepted', result: DELIVERY }))
    expect(states(tree)).toEqual(['Verificato', 'Verificato'])
    expect(buttons(tree)).toEqual([])
    expect(textOf(tree)).toContain('Consegna accettata')
  })
  it('keeps the sources of a row reachable: «Prove» holds the excerpt and the document to compare', () => {
    const mission = info({ state: 'review', result: DELIVERY, sources: [
      { criterion: 0, citation: 'Listino Rossi', excerpt: '18,40 €', document: { name: 'rossi.pdf', sha256: 'a'.repeat(64), unit: 'page', position: 2 }, citationMissing: false, excerptMissing: false }
    ] })
    const tree = show(mission)
    expect(proofs(tree)).toHaveLength(1)
    expect(textOf(proofs(tree)[0]!)).toContain('«18,40 €» [Listino Rossi]')
    expect(textOf(proofs(tree)[0]!)).toContain('Confronta originale')
    expect(at(tree, 'mission-coverage-0')).toBeDefined()
    // the row without a source has no proofs, and says so as soon as the person checks it
    click('Verifica tu')
    const checking = show(mission)
    expect(textOf(checking)).toContain('Verifica manuale · Nessuna fonte associata')
    click('Indietro')
  })
  it('«Verifica tu» opens the switches of the same mission, even when the card is drawn again', () => {
    const mission = info({ state: 'review', result: DELIVERY })
    show(mission)
    click('Verifica tu')
    const tree = show({ ...mission, quality: { mode: 'calculations', checks: [] } })
    expect(buttons(tree)).toEqual(['Vai al prossimo criterio', 'Annulla missione', 'Accetta consegna', 'Contesta', 'Indietro'])
    expect(findAll(tree, (n) => n.attrs.role === 'switch').map((n) => n.attrs['aria-label'])).toEqual(['Ogni prezzo ha la sua fonte', 'Consegna entro il 7 gennaio'])
    expect(button('Accetta consegna')['disabled']).toBe(true)
    expect(textOf(tree)).toContain('Criteri confermati 0/2')
    expect(textOf(tree)).toContain('Conferma i criteri che hai verificato')
    click('Indietro')
    expect(states(show(mission))).toEqual(['Da verificare', 'Da verificare'])
  })
  it('a decision the local revision cannot take is asked under the row, not behind «Prove»', () => {
    const tree = review({ requiredDecisions: ['dispute', null], quality: { mode: 'model', checks: [
      { criterion: 0, status: 'issue', evidence: '410', reason: '10 × 40 = 400.' }
    ] } })
    expect(states(tree)).toEqual(['Da guardare', 'Da verificare'])
    expect(buttons(tree)).toEqual(['Contesta il giudizio', 'Annulla missione', 'Verifica tu', 'Contesta'])
    expect(textOf(tree)).toContain('Conclusione da correggere')
    expect(textOf(tree)).toContain('Da correggere')
  })
})

describe('the other states keep their commands', () => {
  const label = { planning: 'Preparazione del piano', working: 'In corso', paused: 'In pausa dopo i turni attivi', cancelled: 'Annullata' } as const
  it.each([
    ['planning', []], ['working', ['Pausa dopo il turno']], ['paused', ['Riprendi', 'Annulla']], ['cancelled', []]
  ] as const)('%s: %j', (state, expected) => {
    const tree = show(info({ state, plan: PLAN }))
    expect(textOf(tree)).toContain(label[state])
    expect(buttons(tree)).toEqual(expected)
  })
  it('working: the plan read as steps, the pause asked with the same command', async () => {
    expect(textOf(show(info({ state: 'working', plan: PLAN })))).toContain('Preparare i due ordini.')
    click('Pausa dopo il turno')
    await vi.waitFor(() => expect(callsOf('groupMission')).toHaveLength(1))
    expect(callsOf('groupMission')[0]!.args[1]).toMatchObject({ action: 'pause' })
  })
  it('incomplete without a delivery opens the correction form, with its plan field and «Invia correzione»', () => {
    const tree = show(info({ state: 'incomplete', result: null, citationMissing: true }))
    expect(textOf(tree)).toContain('Manca la citazione')
    expect(at(tree, 'mission-plan')).toBeDefined()
    expect(buttons(tree)).toEqual(['Invia correzione', 'Annulla'])
    expect(button('Invia correzione')['disabled']).toBe(true)
  })
  it('the cost stays in view; the ledger, the delegations and the revision sit behind «Dettagli»', () => {
    const tree = show(info({ state: 'working', plan: PLAN, previous: 7, specialistCount: 0, calls: 2,
      delegations: [{ member: 'conti', status: 'delivered', expires: 0, message: 9 }],
      charges: [{ root: 5, source: 'group', agent: 'capo', provider: 'p', model: 'm', cost: 0.1, unknown: 0, calls: 1, input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }] }))
    expect(textOf(tree)).toContain('Costo registrato:')
    const summary = at(tree, 'mission-details')!
    expect(summary.tag).toBe('summary')
    expect(summary.parent!.attrs.open).toBeUndefined()
    for (const kept of ['Consuntivo', 'Revisione della missione #7', 'Turni di squadra riservati al coordinatore', 'Delega sul messaggio #9']) expect(textOf(summary.parent!)).toContain(kept)
  })
  it('what waits for the person stays in view: an escalation to allow, a specialist to reassign', async () => {
    const tree = show(info({ state: 'working', escalations: [{ member: 'conti', providerId: 'p', model: 'm', reason: 'unavailable', estimate: 0.5, status: 'asked', cost: null }] }))
    expect(at(tree, 'mission-escalation')).toBeDefined()
    expect(textOf(tree)).toContain('Conti chiede di usare m')
    expect(textOf(tree)).toContain('Costa al massimo')
    click('Consenti una volta')
    await vi.waitFor(() => expect(callsOf('groupMission')).toHaveLength(1))
    expect(callsOf('groupMission')[0]!.args[1]).toMatchObject({ action: 'escalate', member: 'conti', allow: true })
    const blocked = show(info({ state: 'incomplete', result: null, blockedAssignment: { message: 9, from: 'conti', replacements: ['conti'] } }))
    expect(at(blocked, 'mission-reassign')).toBeDefined()
    expect(textOf(blocked)).toContain('Delega bloccata')
    click('Riassegna a Conti')
    await vi.waitFor(() => expect(callsOf('groupMission')).toHaveLength(2))
    expect(callsOf('groupMission')[1]!.args[1]).toMatchObject({ action: 'reassign', member: 'conti' })
  })
})
