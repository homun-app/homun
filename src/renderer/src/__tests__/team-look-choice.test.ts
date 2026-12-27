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
const { TeamLook, lookSaver } = await import('../components/TeamLook')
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
  page(createElement(TeamLook, { group: { id: 7, name: 'Acquisti', icon: 'store', color: 'red' } as never }))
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

it('lets the last click win when the engine is slow, and shows it meanwhile', async () => {
  const waiting: Array<() => void> = []
  const sent: unknown[] = []
  const shown: unknown[] = []
  const save = lookSaver((look) => { sent.push(look.color); return new Promise((done) => waiting.push(done)) }, (look) => shown.push(look.color), () => undefined)
  void save({ color: 'red' })
  void save({ color: 'blue' })
  const end = save({ color: 'red' })
  for (let i = 0; i < 3; i++) {
    await vi.waitFor(() => expect(waiting).toHaveLength(i + 1))
    waiting[i]!()
  }
  await end
  expect(sent).toEqual(['red', 'blue', 'red'])
  // nothing of its own once saved: from here the team says it
  expect(shown).toEqual(['red', 'blue', 'red', undefined])
})

it('says when a choice was refused, goes back to the saved one, and forgets the refusal at the next click', async () => {
  let refuse = true
  const shown: object[] = []
  const failed: boolean[] = []
  const save = lookSaver(async () => { if (refuse) throw new Error('no') }, (look) => shown.push(look), (v) => failed.push(v))
  await save({ icon: 'truck' })
  expect(failed).toEqual([false, true])
  expect(shown).toEqual([{ icon: 'truck' }, {}])
  refuse = false
  await save({ icon: 'store' })
  expect(failed).toEqual([false, true, false])

  const words = 'Non riesco a salvare la scelta. Riprova.'
  const alerts = (error?: string) => findAll(page(createElement(TeamLookChoice, { onChange: () => undefined, error })), (n) => n.attrs.role === 'alert').map(textOf)
  expect(alerts(words)).toEqual([words])
  expect(alerts()).toEqual([])
})
