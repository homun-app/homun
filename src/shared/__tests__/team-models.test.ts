import { expect, it } from 'vitest'
import { emptyTeamModels, staysLocal, validTeamModels } from '../team-models'

const a = { providerId: 'p', model: 'one' }, b = { providerId: 'p', model: 'two' }

it('accepts only a short list of distinct remote models and a known limit', () => {
  expect(validTeamModels(emptyTeamModels())).toBe(true)
  expect(validTeamModels({ routes: [a, b], cap: 0 })).toBe(true)
  for (const bad of [null, [], { routes: [a, a], cap: 0.2 }, { routes: [a], cap: 5 }, { routes: [a] }, { routes: [a], cap: 0.2, extra: 1 },
    { routes: [{ providerId: 'homun-local', model: 'x' }], cap: 0.2 }, { routes: [{ ...a, key: 'x' }], cap: 0.2 },
    { routes: [a, b, { providerId: 'q', model: 'one' }, { providerId: 'q', model: 'two' }], cap: 0.2 }]) expect(validTeamModels(bad)).toBe(false)
})

it('trusts the address, not the kind of provider, to say that text stays on the user network', () => {
  for (const kind of ['ollama', 'lmstudio', 'openai-compatible']) {
    expect(staysLocal({ kind, baseUrl: 'https://ollama.example.com' }, 'gemma')).toBe(false)
    expect(staysLocal({ kind, baseUrl: 'not a url' }, 'gemma')).toBe(false)
    expect(staysLocal({ kind, baseUrl: 'http://192.168.1.20:11434/v1' }, 'gemma')).toBe(true)
  }
  expect(staysLocal({ kind: 'ollama', baseUrl: '' }, 'gemma')).toBe(true)
  expect(staysLocal({ kind: 'ollama', baseUrl: 'http://127.0.0.1:1' }, 'gemma:cloud')).toBe(false)
})
