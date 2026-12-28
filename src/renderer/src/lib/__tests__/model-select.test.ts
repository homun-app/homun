// Fase impostazioni (I1): le funzioni PURE del ModelSelect — raggruppamento,
// filtro della ricerca, i modelli già in uso, che cosa costa e dove gira, il primo modello adatto.
import { describe, expect, it } from 'vitest'
import { modelEntries, filterModelEntries, firstSuitableModel, modelCostSpec, shownEntries, usedRoutes } from '../model-select'
import type { ModelInfo, ProviderPublic } from '../../../../shared/types'

const model = (id: string, over: Partial<ModelInfo> = {}): ModelInfo => ({
  id,
  source: 'live',
  vision: null,
  tools: null,
  thinkingLevels: [],
  cost: null,
  costSource: null,
  local: false,
  ...over
})

const pub = (id: string, kind: ProviderPublic['kind'], name = id): ProviderPublic => ({
  id, name, kind, baseUrl: 'http://127.0.0.1:1', apiKey: '', enabled: true, hasKey: false
})

describe('modelEntries (I1.2): i modelli pronti, raggruppati per provider', () => {
  it('una voce per modello con la chiave stabile provider::modello e il nome del provider', () => {
    const out = modelEntries(
      [pub('ollama', 'ollama', 'Ollama'), pub('prov', 'openai', 'OpenAI')],
      { ollama: [model('kimi'), model('gemma')], prov: [model('gpt-finto')] }
    )
    expect(out.map((e) => e.key)).toEqual(['ollama::kimi', 'ollama::gemma', 'prov::gpt-finto'])
    expect(out[0]).toMatchObject({ providerId: 'ollama', providerName: 'Ollama', model: { id: 'kimi' } })
  })

  it('provider senza elenco (o che ancora carica) non produce voci', () => {
    expect(modelEntries([pub('p', 'groq')], {})).toEqual([])
  })
})

describe('filterModelEntries: la ricerca del popover', () => {
  const entries = modelEntries(
    [pub('p', 'groq', 'Groq')],
    { p: [model('llama-3.3-70b', { label: 'Llama 3.3' }), model('mixtral')] }
  )
  it('case-insensitive su id ed etichetta; query vuota = tutto', () => {
    expect(filterModelEntries(entries, '')).toHaveLength(2)
    expect(filterModelEntries(entries, 'LLAMA')).toHaveLength(1)
    expect(filterModelEntries(entries, 'llama')[0]!.model.id).toBe('llama-3.3-70b')
    // l'etichetta conta come l'id
    expect(filterModelEntries(entries, '3.3')).toHaveLength(1)
    expect(filterModelEntries(entries, 'zzz')).toEqual([])
  })
})

describe('modelCostSpec: only what the data tells', () => {
  const cost = { input: 3, output: 15, cacheRead: 0, cacheWrite: 0 }
  it('«gratis, resta sul Mac» only for Ollama and LM Studio on this Mac', () => {
    expect(modelCostSpec(pub('o', 'ollama'), model('qwen'))).toEqual({ kind: 'free-local' })
    expect(modelCostSpec(pub('l', 'lmstudio'), model('qwen'))).toEqual({ kind: 'free-local' })
    // another server on this Mac may pass the text on, and bill it
    expect(modelCostSpec(pub('g', 'openai-compatible'), model('qwen'))).toEqual({ kind: 'mac' })
    expect(modelCostSpec({ ...pub('o', 'ollama'), baseUrl: 'http://192.168.1.9:41134' }, model('qwen'))).toEqual({ kind: 'network' })
  })
  it('a cloud model of Ollama is never free, wherever Ollama runs', () => {
    expect(modelCostSpec(pub('o', 'ollama'), model('kimi:cloud'))).toEqual({ kind: 'ollama-cloud' })
    expect(modelCostSpec({ ...pub('o', 'ollama'), baseUrl: 'http://192.168.1.9:41134' }, model('kimi-cloud'))).toEqual({ kind: 'ollama-cloud' })
  })
  it('the price when there is one, otherwise «non noto»', () => {
    const online = { ...pub('a', 'anthropic'), baseUrl: 'https://api.anthropic.com' }
    expect(modelCostSpec(online, model('sonnet', { cost }))).toEqual({ kind: 'price', input: 3, output: 15 })
    expect(modelCostSpec(online, model('sonnet'))).toEqual({ kind: 'unknown' })
  })
})

describe('usedRoutes and shownEntries', () => {
  it('the chosen model, the main one, then those of the bots, once each', () => {
    const r = (providerId: string, m: string) => ({ providerId, model: m })
    expect(usedRoutes(r('a', '1'), r('a', '2'), [r('a', '1'), { providerId: null, model: null }, r('b', '1')]))
      .toEqual([r('a', '1'), r('a', '2'), r('b', '1')])
    expect(usedRoutes(null, null, [])).toEqual([])
  })
  it('a long list keeps the chosen model in sight', () => {
    const all = modelEntries([pub('p', 'openrouter')], { p: Array.from({ length: 60 }, (_, i) => model(`m${i}`)) })
    expect(shownEntries(all, null)).toHaveLength(50)
    expect(shownEntries(all, 'p::m55').map((e) => e.model.id).slice(0, 2)).toEqual(['m55', 'm0'])
    expect(shownEntries(all, 'p::m55')).toHaveLength(50)
  })
})

describe('firstSuitableModel (I1.2): il primo adatto dopo un collegamento', () => {
  it('il predefinito del tipo vince se c\'è e usa i tool', () => {
    const ms = [model('altro'), model('kimi-k3:cloud', { tools: true })]
    expect(firstSuitableModel(ms, 'kimi-k3:cloud')).toBe(1)
  })

  it('senza predefinito: il primo che NON dichiara «niente tool»', () => {
    const ms = [model('no-tools', { tools: false }), model('con-tools', { tools: true }), model('sconosciuto')]
    expect(firstSuitableModel(ms, null)).toBe(1)
  })

  it('tutti sconosciuti o lista vuota: il primo (o -1)', () => {
    expect(firstSuitableModel([model('a'), model('b')], null)).toBe(0)
    expect(firstSuitableModel([], null)).toBe(-1)
  })
})
