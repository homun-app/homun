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

describe('A2.3 (fase aspetto): StateSign variant="slot" nella casella di sinistra', () => {
  const CSS = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8')

  it('fermo → null (la casella resta vuota)', () => {
    expect(htmlOf(createElement(StateSign, { state: 'fermo', variant: 'slot', testid: 'row-state' }))).toBe('')
  })

  it('lavora → cerchio 12 px con traccia primary 25% e arco primary, aria-label «lavora»', () => {
    const html = htmlOf(createElement(StateSign, { state: 'lavora', variant: 'slot', testid: 'row-state' }))
    const root = parseHtml(html)
    const sign = findAll(root, (n) => n.attrs['data-testid'] === 'row-state')[0]
    expect(sign).toBeTruthy()
    expect(sign!.attrs['data-state']).toBe('lavora')
    expect(sign!.attrs.role).toBe('img')
    expect(sign!.attrs['aria-label']).toBeTruthy()
    const svg = findAll(sign!, (n) => n.tag === 'svg')[0]
    expect(svg?.attrs.width).toBe('12')
    expect(svg?.attrs.height).toBe('12')
    expect(findAll(sign!, (n) => (n.attrs.class ?? '').includes('state-slot-track'))).toHaveLength(1)
    expect(findAll(sign!, (n) => (n.attrs.class ?? '').includes('state-slot-arc'))).toHaveLength(1)
  })

  it('aspetta-te → punto pieno 6 px primary; finito → punto pieno 6 px muted-foreground', () => {
    const waitRoot = parseHtml(htmlOf(createElement(StateSign, { state: 'aspetta-te', variant: 'slot', testid: 'row-state' })))
    const waitSign = findAll(waitRoot, (n) => n.attrs['data-testid'] === 'row-state')[0]
    expect(waitSign?.attrs['data-state']).toBe('aspetta-te')
    expect(waitSign?.attrs['aria-label']).toBeTruthy()
    expect(findAll(waitSign!, (n) => (n.attrs.class ?? '').includes('state-slot-dot--waiting'))).toHaveLength(1)

    const doneRoot = parseHtml(htmlOf(createElement(StateSign, { state: 'finito', variant: 'slot', testid: 'row-state' })))
    const doneSign = findAll(doneRoot, (n) => n.attrs['data-testid'] === 'row-state')[0]
    expect(doneSign?.attrs['data-state']).toBe('finito')
    expect(doneSign?.attrs['aria-label']).toBeTruthy()
    expect(findAll(doneSign!, (n) => (n.attrs.class ?? '').includes('state-slot-dot--done'))).toHaveLength(1)
  })

  it('la variante default NON cambia (le card in chat tengono side-sign / side-dots / side-wait)', () => {
    const html = htmlOf(createElement(StateSign, { state: 'aspetta-te' }))
    expect(html).toContain('side-sign')
    expect(html).toContain('side-wait-dot')
    expect(html).not.toContain('side-slot-sign')
  })

  it('styles.css: misure (16 px slot, 12 px cerchio, 6 px punto), colori (--primary, --muted-foreground) e prefers-reduced-motion', () => {
    expect(CSS).toMatch(/\.side-slot-sign\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;/)
    expect(CSS).toMatch(/\.state-slot-spin\s*\{[^}]*width:\s*12px;[^}]*height:\s*12px;/)
    expect(CSS).toMatch(/\.state-slot-track\s*\{[^}]*stroke:\s*color-mix\(in oklch,\s*var\(--primary\)\s*25%,\s*transparent\)/)
    expect(CSS).toMatch(/\.state-slot-arc\s*\{[^}]*stroke:\s*var\(--primary\)/)
    expect(CSS).toMatch(/\.state-slot-dot\s*\{[^}]*width:\s*6px;[^}]*height:\s*6px;/)
    expect(CSS).toMatch(/\.state-slot-dot--waiting\s*\{[^}]*background:\s*var\(--primary\)/)
    expect(CSS).toMatch(/\.state-slot-dot--done\s*\{[^}]*background:\s*var\(--muted-foreground\)/)
    expect(CSS).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*\.state-slot-spin\s*\{\s*animation:\s*none\s*!important;\s*\}/)
  })
})
