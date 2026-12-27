// P6 (fase uso-permessi): gli stati in chat parlano come la barra — la card
// dell'aiutante, la card dei task e la riga di stato del turno usano lo
// STESSO componente StateSign della barra (lavora / aspetta te / finito /
// fermo), con gli stessi keyframes e colori. NIENTE emoji di stato.
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, findAll } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

const { SubagentCard } = await import('../components/SubagentCard')
const { TaskCard } = await import('../components/TaskCard')
const { StateSign } = await import('../components/StateSign')
const { useStore } = await import('../store')

const STATE_EMOJIS = ['⏳', '✓', '⚠', '⛔', '⏱', '⏹', '✋', '❓']

const subEntry: TranscriptEntry = {
  id: 7,
  agentId: 'bot-padre',
  kind: 'send-message',
  role: 'assistant',
  content: '',
  meta: { message: { type: 'subagent', subagentId: 'sub-1', title: 'Cerca i biglietti' } },
  createdAt: 900
}
const taskEntry: TranscriptEntry = {
  id: 8,
  agentId: 'bot-padre',
  kind: 'send-message',
  role: 'assistant',
  content: '',
  meta: { message: { type: 'task', taskId: 5 } },
  createdAt: 910
}

const subOf = (over: Record<string, unknown>) => ({
  id: 'sub-1',
  parentId: 'bot-padre',
  parentTaskId: null,
  batchId: 'b1',
  title: 'Cerca i biglietti',
  status: 'running' as const,
  summary: null,
  reportPath: null,
  createdAt: 800,
  startedAt: 850,
  finishedAt: null,
  deadlineAt: 9e15,
  agentStatus: 'running' as const,
  steps: 3,
  pendingApprovals: [] as TranscriptEntry[],
  ...over
})
const taskOf = (over: Record<string, unknown>) => ({
  id: 5,
  agentId: 'bot-padre',
  title: 'Ricerca dei prezzi',
  status: 'working' as const,
  createdAt: 800,
  updatedAt: 900,
  summary: null,
  ...over
})

const htmlOf = (el: React.ReactElement): string => renderHtml(el)

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('P6: la card dell\'aiutante usa StateSign, niente emoji di stato', () => {
  it('al lavoro → il segno data-state="lavora" della barra; NESSUNA emoji', () => {
    setStoreStateForRender(useStore as never, { subagents: [subOf({})] })
    const html = htmlOf(createElement(SubagentCard, { entry: subEntry }))
    const root = parseHtml(html)
    expect(findAll(root, (n) => n.attrs['data-state'] === 'lavora')).toBeTruthy()
    for (const e of STATE_EMOJIS) expect(html).not.toContain(e)
  })

  it('in attesa dell\'utente → data-state="aspetta-te"; finito → data-state="finito"', () => {
    setStoreStateForRender(useStore as never, {
      subagents: [subOf({ status: 'running', agentStatus: 'paused-for-approval' })]
    })
    const waiting = parseHtml(htmlOf(createElement(SubagentCard, { entry: subEntry })))
    expect(findAll(waiting, (n) => n.attrs['data-state'] === 'aspetta-te')).toBeTruthy()
    setStoreStateForRender(useStore as never, {
      subagents: [subOf({ status: 'done', agentStatus: 'idle', finishedAt: 1000, summary: 'fatto' })]
    })
    const doneHtml = htmlOf(createElement(SubagentCard, { entry: subEntry }))
    const done = parseHtml(doneHtml)
    expect(findAll(done, (n) => n.attrs['data-state'] === 'finito')).toBeTruthy()
    for (const e of STATE_EMOJIS) expect(doneHtml).not.toContain(e)
  })

  it('la card dei task (il lavoro in un thread) usa gli STESSI segni', () => {
    setStoreStateForRender(useStore as never, { tasks: [taskOf({ status: 'working' })] })
    const working = parseHtml(htmlOf(createElement(TaskCard, { entry: taskEntry })))
    expect(findAll(working, (n) => n.attrs['data-state'] === 'lavora')).toBeTruthy()
    setStoreStateForRender(useStore as never, { tasks: [taskOf({ status: 'needs_input' })] })
    const needsHtml = htmlOf(createElement(TaskCard, { entry: taskEntry }))
    const needs = parseHtml(needsHtml)
    expect(findAll(needs, (n) => n.attrs['data-state'] === 'aspetta-te')).toBeTruthy()
    for (const e of STATE_EMOJIS) expect(needsHtml).not.toContain(e)
  })

  it('guardia sul sorgente: Sidebar, SubagentCard, TaskCard e la riga di stato del turno usano lo STESSO componente', () => {
    const read = (f: string): string => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')
    // il componente condiviso esiste ed è quello della barra
    expect(read('../components/StateSign.tsx')).toMatch(/export function StateSign/)
    expect(read('../components/Sidebar.tsx')).toMatch(/import \{ StateSign[^}]*\} from '\.\/StateSign'/)
    expect(read('../components/SubagentCard.tsx')).toMatch(/import \{ StateSign[^}]*\} from '\.\/StateSign'/)
    expect(read('../components/TaskCard.tsx')).toMatch(/import \{ StateSign[^}]*\} from '\.\/StateSign'/)
    // la riga di stato del turno (il pièdi della vista del sottoagente) pure
    expect(read('../components/Chat.tsx')).toMatch(/import \{ StateSign[^}]*\} from '\.\/StateSign'/)
  })
})

describe('StateSign variant="slot": le righe della barra', () => {
  const CSS = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8')

  it('fermo → null (la casella resta vuota)', () => {
    expect(htmlOf(createElement(StateSign, { state: 'fermo', variant: 'slot', testid: 'row-state' }))).toBe('')
  })

  it('lavora → un cerchietto, con il nome dello stato per chi ascolta', () => {
    const sign = parseHtml(htmlOf(createElement(StateSign, { state: 'lavora', variant: 'slot', testid: 'row-state' }))).children[0]!
    expect(sign.attrs['data-state']).toBe('lavora')
    expect(sign.attrs.role).toBe('img')
    expect(sign.attrs['aria-label']).toBe('lavora')
    expect(sign.children.map((n) => n.attrs.class)).toEqual(['state-slot-work'])
  })

  it('aspetta-te → il punto; finito → nessun segno a vista, solo per chi ascolta', () => {
    const of = (state: 'aspetta-te' | 'finito') => parseHtml(htmlOf(createElement(StateSign, { state, variant: 'slot', testid: 'row-state' }))).children[0]!
    expect(of('aspetta-te').children.map((n) => n.attrs.class)).toEqual(['state-slot-dot state-slot-dot--waiting'])
    expect(of('finito').attrs.class).toBe('sr-only')
    expect(of('finito').attrs['aria-label']).toBe('finito')
    expect(of('finito').children).toEqual([])
  })

  it('la variante default NON cambia (le card in chat tengono side-sign / side-dots / side-wait)', () => {
    const html = htmlOf(createElement(StateSign, { state: 'aspetta-te' }))
    expect(html).toContain('side-sign')
    expect(html).toContain('side-wait-dot')
    expect(html).not.toContain('side-slot-sign')
  })

  it('styles.css: 12 px il posto, 7 il punto verde, 8 il cerchietto grigio; niente si muove', () => {
    const regola = (nome: string): string => new RegExp(`\\.${nome}\\s*\\{([^}]*)\\}`).exec(CSS)?.[1] ?? ''
    expect(regola('side-slot-sign')).toMatch(/width:\s*12px;[^}]*height:\s*12px/)
    expect(regola('state-slot-dot')).toMatch(/width:\s*7px;[^}]*height:\s*7px/)
    expect(regola('state-slot-dot--waiting')).toMatch(/background:\s*var\(--primary\)/)
    expect(regola('state-slot-work')).toMatch(/width:\s*8px;[^}]*height:\s*8px;[^}]*var\(--muted-foreground\)/)
    for (const n of ['side-slot-sign', 'state-slot-dot', 'state-slot-work']) expect(regola(n)).not.toContain('animation')
    // fuori dai livelli il suo display vincerebbe su `group-hover:hidden`, e il segno resterebbe accanto al «⋯»
    expect(CSS).toMatch(/@layer components\s*\{\s*\.side-slot-sign\b/)
  })
})
