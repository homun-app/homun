// The icon and color of a team: what the person sees before choosing, after, and when saving fails.
import './render-helper-install'
import { beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { i18n } from '@lingui/core'
import { findAll, parseHtml, renderHtml, setStoreStateForRender, textOf } from './render-helper'
import { itCatalogEntries } from './po-helper'
import { TEAM_COLORS, TEAM_ICONS } from '../../../shared/team-look'

const made: Array<{ type: unknown; props: Record<string, unknown> }> = []
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { made.push({ type, props }); return m.jsxDEV!(type, props, ...rest) } }
})
i18n.load('it', itCatalogEntries())
i18n.activate('it')
const { TeamLookChoice, TeamLookPicker, TeamMark } = await import('../components/ui/team-look')
const { TeamLook } = await import('../components/TeamLook')
const { saveLook, lookSaving } = await import('../lib/team-look-saves')
const { useStore } = await import('../store')

const page = (el: Parameters<typeof renderHtml>[0]) => { made.length = 0; return parseHtml(renderHtml(el)) }
const mark = (props: object): string => String(findAll(page(createElement(TeamMark, props as never)), (n) => n.tag === 'svg')[0]!.attrs.class)
const picked = (props: object) => findAll(page(createElement(TeamLookChoice, { onChange: () => undefined, ...props } as never)), (n) => n.attrs['aria-checked'] === 'true').map((n) => n.attrs['aria-label'])

beforeEach(() => { made.length = 0 })

it('shows the people icon without color until someone chooses, and for a name it does not know', () => {
  for (const look of [{}, { icon: null, color: null }, { icon: 'rocket', color: 'green' }]) {
    expect(mark(look)).toMatch(/lucide-users .*text-foreground/)
    expect(picked(look)).toEqual(['Persone', 'Nessun colore'])
  }
  expect(mark({ icon: 'shopping-cart', color: 'blue' })).toMatch(/lucide-shopping-cart .*text-team-blue/)
  expect(picked({ icon: 'shopping-cart', color: 'blue' })).toEqual(['Acquisti', 'Blu'])
})

it('offers every icon and color with a name of its own', () => {
  const names = findAll(page(createElement(TeamLookChoice, { onChange: () => undefined })), (n) => n.attrs.role === 'radio').map((n) => n.attrs['aria-label'])
  expect(names).toHaveLength(TEAM_ICONS.length + TEAM_COLORS.length + 1)
  expect(new Set(names).size).toBe(names.length)
  expect(names).not.toContain('')
})

it('saves only what changed, and both when going back to nothing chosen', async () => {
  const update = vi.fn(async (_id: number, _look: object) => undefined)
  setStoreStateForRender(useStore, { groupUpdate: update } as never)
  page(createElement(TeamLook, { group: { id: 7, createdAt: 1, name: 'Acquisti', icon: 'store', color: 'red' } as never }))
  const save = made.find((e) => e.type === TeamLookPicker)!.props.onChange as (look: object) => void
  page(createElement(TeamLookChoice, { icon: 'store', color: 'red', onChange: save }))
  const [icons, colors] = made.filter((e) => typeof e.props.onValueChange === 'function').map((e) => e.props.onValueChange as (v: string) => void)
  // one at a time, in the order of the clicks
  icons!('truck')
  icons!('') // the chosen one clicked again stays
  colors!('sky')
  colors!('none')
  ;(made.find((e) => e.type === 'button' && String(e.props.className).includes('justify-center'))!.props.onClick as () => void)()
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(4))
  expect(update.mock.calls).toEqual([[7, { icon: 'truck' }], [7, { color: 'sky' }], [7, { color: null }], [7, { icon: null, color: null }]])
})

it('keeps one queue for each team: the last click wins from any picker, and the other teams do not wait', async () => {
  const answer: Array<() => void> = []
  const sent: unknown[] = []
  setStoreStateForRender(useStore, { groupUpdate: (id: number, look: { color?: string }) => { sent.push([id, look.color]); return new Promise<void>((done) => answer.push(done)) } } as never)
  // each call draws a picker anew, as when the person leaves the team and comes back
  const picker = (id: number) => {
    page(createElement(TeamLook, { group: { id, createdAt: 2, name: 'x', color: 'green' } as never }))
    return made.find((e) => e.type === TeamLookPicker)!.props as { color: string; onChange: (look: object) => void }
  }
  picker(1).onChange({ color: 'red' })
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(picker(2).color).toBe('green')
  picker(2).onChange({ color: 'sky' })
  picker(1).onChange({ color: 'blue' })
  await vi.waitFor(() => expect(sent).toHaveLength(2))
  // blue waits for the answer about red, and is already the one on show
  expect(sent).toEqual([[1, 'red'], [2, 'sky']])
  expect(picker(1).color).toBe('blue')
  answer[0]!()
  await vi.waitFor(() => expect(sent).toHaveLength(3))
  expect(sent[2]).toEqual([1, 'blue'])
  expect(picker(1).color).toBe('blue')
  answer[1]!()
  answer[2]!()
  // nothing of its own once saved: from here the team says it
  await vi.waitFor(() => expect([picker(1).color, picker(2).color]).toEqual(['green', 'green']))
})

it('says when a choice was refused and goes back to the saved one; the next click saves', async () => {
  let refuse = true
  const sent: object[] = []
  const send = async (look: object) => { sent.push(look); if (refuse) throw new Error('no') }
  const first = saveLook('a', { icon: 'truck' }, send)
  expect(lookSaving('a')).toEqual({ picked: { icon: 'truck' }, failed: false })
  await first
  expect(lookSaving('a')).toEqual({ picked: {}, failed: true })
  refuse = false
  const second = saveLook('a', { icon: 'store' }, send)
  expect(lookSaving('a')).toEqual({ picked: { icon: 'store' }, failed: false })
  await second
  expect(sent).toEqual([{ icon: 'truck' }, { icon: 'store' }])
  expect(lookSaving('a')).toEqual({ picked: {}, failed: false })
})

it('forgets a refusal only when the same thing was chosen again', async () => {
  const refuseRed = async (look: { color?: unknown }) => { if (look.color === 'red') throw new Error('no') }
  void saveLook('b', { color: 'red' }, refuseRed)
  await saveLook('b', { color: 'blue' }, refuseRed)
  expect(lookSaving('b')).toEqual({ picked: {}, failed: false })
  void saveLook('c', { color: 'red' }, refuseRed)
  await saveLook('c', { icon: 'truck' }, refuseRed)
  expect(lookSaving('c')).toEqual({ picked: {}, failed: true })
})

it('shows the sentence of a refusal', () => {
  const words = 'Non riesco a salvare la scelta. Riprova.'
  const alerts = (error?: string) => findAll(page(createElement(TeamLookChoice, { onChange: () => undefined, error })), (n) => n.attrs.role === 'alert').map(textOf)
  expect(alerts(words)).toEqual([words])
  expect(alerts()).toEqual([])
})
