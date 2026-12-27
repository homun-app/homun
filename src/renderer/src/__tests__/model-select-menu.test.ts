// The menu of the models (mockups approved on 27 December 2026): the three views, what each row
// says, and that choosing saves what it saved before.
import './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, type HtmlNode } from './render-helper'
import type { ModelInfo } from '../../../shared/types'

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
const { ModelSelect } = await import('../components/ui/ModelSelect')
const { Segmented } = await import('../components/ui/segmented')
const { useStore } = await import('../store')

const model = (id: string, over: Partial<ModelInfo> = {}): ModelInfo =>
  ({ id, source: 'live', vision: false, tools: true, thinkingLevels: [], cost: null, costSource: null, local: false, ...over })
const price = { input: 3, output: 15, cacheRead: 0, cacheWrite: 0 }
const MODELS: Record<string, ModelInfo[] | null> = {
  a: [
    model('opus', { label: 'Claude Opus', vision: true, thinkingLevels: ['low', 'medium', 'high'], cost: price }),
    model('sonnet', { label: 'Claude Sonnet', vision: true, thinkingLevels: ['off', 'low', 'medium', 'high'] })
  ],
  o: [model('qwen', { vision: true }), model('kimi:cloud', { vision: null })],
  g: [model('gemma', { tools: false })],
  x: null
}
const PROVIDERS = [
  { id: 'a', name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', enabled: true, hasKey: true },
  { id: 'o', name: 'Ollama', kind: 'ollama', baseUrl: 'http://127.0.0.1:41134', enabled: true, hasKey: false },
  { id: 'g', name: 'Server ufficio', kind: 'openai-compatible', baseUrl: 'http://192.168.1.4:8000/v1', enabled: true, hasKey: false },
  { id: 'x', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', enabled: true, hasKey: true }
]
const onChange = vi.fn()
const onThinking = vi.fn()
function render(props: Record<string, unknown> = {}): HtmlNode {
  capture.els.length = 0
  const { initial, ...rest } = props
  // the drawn logos carry their own name
  const html = renderHtml(createElement(ModelSelect, {
    value: { providerId: 'a', model: 'opus' }, onChange, defaultOpen: true, ...rest,
    initial: { models: MODELS, ...(initial as object) }
  } as never))
  return parseHtml(html.replace(/<title>[^<]*<\/title>/g, ''))
}
const options = (tree: HtmlNode): string[] => findAll(tree, (n) => n.attrs.role === 'option').map((n) => textOf(n).trim())
const click = (id: RegExp): void => {
  const el = capture.els.filter((e) => e.type === 'button' && id.test(String(e.props.title ?? ''))).at(-1)
  expect(el, `no row ${id}`).toBeTruthy()
  ;(el!.props.onClick as () => void)()
}

beforeEach(() => {
  onChange.mockClear()
  onThinking.mockClear()
  setStoreStateForRender(useStore, {
    providers: PROVIDERS as never,
    mainModel: { providerId: 'a', model: 'opus' } as never,
    agents: [{ id: '1', providerId: 'o', model: 'qwen' }, { id: '2', providerId: 'a', model: 'sonnet', archivedAt: 5 }] as never
  })
})

describe('the first view', () => {
  it('models in use, sources with where they are, the one that does not answer, and one more to connect', () => {
    const tree = render()
    expect(options(tree)).toEqual([
      'Claude OpusAnthropic', 'qwenOllama', // the archived bot does not count
      'AnthropicOnline, a consumo', 'OllamaSul tuo Mac e nel cloud', 'Server ufficioSulla tua rete',
      'Collega un’altra fonte'
    ])
    const silent = findAll(tree, (n) => n.attrs['data-testid'] === 'model-source').map(textOf).find((x) => x.includes('OpenAI'))
    expect(silent).toBe('OpenAINon rispondeRiprova')
  })
  it('the closed row has the name, and the source in its title', () => {
    const closed = findAll(render(), (n) => n.attrs['aria-haspopup'] === 'listbox')[0]!
    expect(textOf(closed)).toBe('Claude Opus')
    expect(closed.attrs.title).toBe('Claude Opus, Anthropic')
  })
  it('for a screen only the models that see are offered', () => {
    expect(options(render({ visionOnly: true, value: null, initial: { source: 'o' } }))).toEqual(['qwenGratis, resta sul Mac. Vede le immagini'])
  })
})

describe('one source, and a search across them', () => {
  it('each model says what it costs and what it can do, only as far as it is known', () => {
    expect(options(render({ initial: { source: 'a' } }))).toEqual([
      expect.stringMatching(/^Claude Opus3\s\$ e 15\s\$ per milione\. Vede le immagini, ragiona$/),
      'Claude SonnetPrezzo non noto. Vede le immagini, ragiona'
    ])
    expect(options(render({ initial: { source: 'o' } }))[1]).toBe('kimi:cloudNel cloud di Ollama, a consumo. Immagini: non noto')
    expect(options(render({ initial: { source: 'g' } }))).toEqual(['gemmaSulla tua rete. Non usa strumenti: può solo rispondere'])
  })
  it('a search says from which source each model comes', () => {
    const tree = render({ initial: { query: 'e' } })
    expect(textOf(tree)).toContain('4 risultati, da 3 fonti')
    expect(options(tree).some((o) => o.startsWith('qwen, Ollama'))).toBe(true)
  })
})

describe('what is saved is what was saved before', () => {
  it('a model in use, a model of a source, and no model', () => {
    render(); click(/^qwen$/)
    expect(onChange).toHaveBeenLastCalledWith({ providerId: 'o', model: 'qwen' })
    render({ initial: { source: 'a' } }); click(/^sonnet$/)
    expect(onChange).toHaveBeenLastCalledWith({ providerId: 'a', model: 'sonnet' })
    render({ allowFollowMain: true })
    const follow = capture.els.find((e) => e.props.role === 'option')!
    ;(follow.props.onClick as () => void)()
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
  it('how much it reasons: the levels of the model, the automatic one saved as «default»', () => {
    render({ onThinking, thinking: 'medium' })
    const seg = capture.els.find((e) => e.type === Segmented)!.props as { value: string; options: Array<{ value: string; label: string }>; onChange(v: string): void }
    expect(seg.value).toBe('medium')
    expect(seg.options.map((o) => o.label)).toEqual(['Auto', 'Basso', 'Medio', 'Alto'])
    seg.onChange('default')
    expect(onThinking).toHaveBeenLastCalledWith('default')
  })
  it('more levels than fit in a row become a list; none is said', () => {
    const many = render({ onThinking, value: { providerId: 'a', model: 'sonnet' } })
    expect(findAll(many, (n) => n.tag === 'option').map((n) => n.attrs.value)).toEqual(['default', 'off', 'low', 'medium', 'high'])
    expect(textOf(render({ onThinking, value: { providerId: 'o', model: 'qwen' } }))).toContain('Questo modello non ha livelli di ragionamento.')
  })
})
