// R12 (fase ritocchi-beta31): la mezza riga del provider in Impostazioni › Modelli.
// Un provider Ollama sul Mac con almeno un modello cloud (`:cloud` / `-cloud`,
// riconosciuto tramite `isLocalModel` di R7) NON dice «gratis e privato» ma
// quanti stanno nel cloud di Ollama, a consumo.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import * as ModelsPageMod from '../components/settings/ModelsPage'

const ollamaMac = {
  kind: 'ollama' as const,
  baseUrl: 'http://127.0.0.1:41134',
  discovered: false,
  hasKey: false
}

describe('R12: providerPlaceLineSpec (ModelsPage)', () => {
  const fn = (ModelsPageMod as Record<string, unknown>).providerPlaceLineSpec as (
    p: { kind: string; baseUrl?: string | null; discovered?: boolean; hasKey: boolean },
    models?: ReadonlyArray<{ id: string }>
  ) => unknown

  it('esporta la funzione pura providerPlaceLineSpec', () => {
    expect(typeof fn).toBe('function')
  })

  it('Ollama sul Mac con almeno un :cloud → mac-ollama-cloud con il conteggio dei modelli', () => {
    expect(fn(ollamaMac, [{ id: 'prova:cloud' }, { id: 'prova:7b' }])).toEqual({
      kind: 'mac-ollama-cloud',
      count: 2,
      cloud: 1
    })
  })

  it('Ollama sul Mac con un solo modello -cloud (case-insensitive) → mac-ollama-cloud con count 1', () => {
    expect(fn(ollamaMac, [{ id: 'gpt-oss:120b-CLOUD' }])).toEqual({
      kind: 'mac-ollama-cloud',
      count: 1,
      cloud: 1
    })
  })

  it('Ollama sul Mac con soli modelli locali (incluso «cloud» nel mezzo del nome) → mac-local', () => {
    expect(fn(ollamaMac, [{ id: 'prova:7b' }])).toEqual({
      kind: 'mac-local',
      count: 1
    })
    expect(fn(ollamaMac, [{ id: 'cloudy-model:7b' }, { id: 'llama3:8b' }])).toEqual({
      kind: 'mac-local',
      count: 2
    })
  })

  it('Ollama sul Mac prima della prova (models undefined o vuoto) → mac-local', () => {
    expect(fn(ollamaMac, undefined)).toEqual({ kind: 'mac-local', count: undefined })
    expect(fn(ollamaMac, [])).toEqual({ kind: 'mac-local', count: 0 })
  })

  it('provider non-Ollama sul Mac o su rete/internet → invariato', () => {
    expect(
      fn({ kind: 'lmstudio', baseUrl: 'http://127.0.0.1:41234/v1', discovered: false, hasKey: false }, [{ id: 'foo:cloud' }])
    ).toEqual({ kind: 'mac-local', count: 1 })
    expect(
      fn({ kind: 'ollama', baseUrl: 'http://192.168.1.5:41134', discovered: false, hasKey: false }, [{ id: 'prova:cloud' }])
    ).toEqual({ kind: 'network', count: 1 })
    expect(
      fn({ kind: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1', discovered: false, hasKey: true }, [{ id: 'deepseek-chat' }])
    ).toEqual({ kind: 'api-key', count: 1 })
    expect(
      fn({ kind: 'openai-compatible', baseUrl: 'https://api.example.com/v1', discovered: false, hasKey: false }, [])
    ).toEqual({ kind: 'external', count: 0 })
  })
})
