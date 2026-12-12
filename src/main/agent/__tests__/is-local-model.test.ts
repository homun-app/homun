// R7 (fase ritocchi-beta31): isLocalModel(kind, modelId) — i modelli Ollama
// del cloud (:cloud / -cloud) NON sono locali.
import { describe, expect, it } from 'vitest'
import { isLocalModel } from '../live-models'
import { modelCapabilities } from '../llm-pi'
import type { ProviderConfig } from '../../../shared/types'

describe('R7: isLocalModel(kind, modelId)', () => {
  it('provider non locali → sempre false', () => {
    expect(isLocalModel('openai', 'gpt-4o')).toBe(false)
    expect(isLocalModel('anthropic', 'claude-sonnet-4-6')).toBe(false)
    expect(isLocalModel('zai', 'glm-5.3')).toBe(false)
    expect(isLocalModel('deepseek', 'deepseek-chat')).toBe(false)
  })

  it('provider locali diversi da ollama → true (con o senza tag)', () => {
    expect(isLocalModel('lmstudio', 'qwen3:8b')).toBe(true)
    expect(isLocalModel('homun-local', 'qwen3.5-4b')).toBe(true)
    expect(isLocalModel('openai-compatible', 'my-model')).toBe(true)
    expect(isLocalModel('custom', 'custom-model:latest')).toBe(true)
  })

  it('ollama locale: senza tag, con tag normale, o con «cloud» nel mezzo del nome → true', () => {
    expect(isLocalModel('ollama', 'llama3')).toBe(true)
    expect(isLocalModel('ollama', 'prova:7b')).toBe(true)
    expect(isLocalModel('ollama', 'cloudy-model:7b')).toBe(true)
    expect(isLocalModel('ollama', 'cloudy-model')).toBe(true)
    expect(isLocalModel('ollama', 'cloud:7b')).toBe(true)
    expect(isLocalModel('ollama', 'my-cloud-helper:latest')).toBe(true)
    expect(isLocalModel('ollama', '')).toBe(true)
    expect(isLocalModel('ollama', undefined)).toBe(true)
  })

  it('ollama cloud: tag :cloud o -cloud (anche maiuscole) → false', () => {
    expect(isLocalModel('ollama', 'glm-5.3:cloud')).toBe(false)
    expect(isLocalModel('ollama', 'glm-5.3-flash:cloud')).toBe(false)
    expect(isLocalModel('ollama', 'gpt-oss:120b-cloud')).toBe(false)
    expect(isLocalModel('ollama', 'GLM-5.3:CLOUD')).toBe(false)
    expect(isLocalModel('ollama', 'gpt-oss:120B-CLOUD')).toBe(false)
    expect(isLocalModel('ollama', 'kimi-k3:Cloud')).toBe(false)
    expect(isLocalModel('ollama', 'qwen3-coder:480b-Cloud')).toBe(false)
    expect(isLocalModel('ollama', 'prova-cloud')).toBe(false)
  })

  it('modelCapabilities: modello Ollama :cloud riceve il prezzo personalizzato, Ollama locale resta null', () => {
    const p: ProviderConfig = { id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: 'http://127.0.0.1:1', apiKey: '', enabled: true }
    const prices = { ollama: { 'prova:cloud': { input: 1, output: 2 }, 'prova:7b': { input: 1, output: 2 } } }
    const cloud = modelCapabilities(p, 'prova:cloud', prices)
    const local = modelCapabilities(p, 'prova:7b', prices)
    expect(cloud.cost).toEqual({ input: 1, output: 2, cacheRead: 0, cacheWrite: 0 })
    expect(cloud.costSource).toBe('custom')
    expect(local.cost).toBeNull()
    expect(local.costSource).toBeNull()
  })
})
