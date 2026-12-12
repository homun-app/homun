// R6 (fase ritocchi-beta31): gruppi del selettore del modello — etichetta
// leggibile, spazio sopra ogni gruppo dopo il primo, stile caption/muted/semibold
// e role="group" + aria-labelledby + role="presentation".
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { providerGroupLabel } from '../components/ui/ModelSelect'

describe('R6: providerGroupLabel — nome leggibile del provider nei gruppi di ModelSelect', () => {
  it('usa il nome configurato quando è già leggibile', () => {
    expect(providerGroupLabel({ id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: 'http://localhost:11434' })).toBe('Ollama')
    expect(providerGroupLabel({ id: 'ds', name: 'DeepSeek Azienda', kind: 'deepseek', baseUrl: 'https://api.deepseek.com' })).toBe('DeepSeek Azienda')
  })

  it('se il nome è l\'host nudo di un tipo noto (o manca), mostra il nome leggibile del tipo', () => {
    expect(providerGroupLabel({ id: 'ds', name: 'api.deepseek.com', kind: 'deepseek', baseUrl: 'https://api.deepseek.com' })).toBe('DeepSeek')
    expect(providerGroupLabel({ id: 'zai', name: 'api.z.ai', kind: 'zai', baseUrl: 'https://api.z.ai/api/paas/v4' })).toBe('Z.ai')
    expect(providerGroupLabel({ id: 'ol', name: '', kind: 'ollama', baseUrl: 'http://localhost:11434' })).toBe('Ollama')
  })

  it('per openai-compatible senza nome usa il nome configurato o ricade sull\'host', () => {
    expect(providerGroupLabel({ id: 'gw', name: 'Gateway', kind: 'openai-compatible', baseUrl: 'https://api.together.xyz/v1' })).toBe('Gateway')
    expect(providerGroupLabel({ id: 'gw2', name: '', kind: 'openai-compatible', baseUrl: 'https://api.together.xyz/v1' })).toBe('api.together.xyz')
  })

  it('struttura accessibile e stile dei gruppi in ModelSelect.tsx', () => {
    const src = readFileSync(fileURLToPath(new URL('../components/ui/ModelSelect.tsx', import.meta.url)), 'utf8')
    expect(src).toContain('role="group" aria-labelledby={headId}')
    expect(src).toContain('role="presentation"')
    expect(src).toContain('text-caption font-semibold text-muted-foreground')
    expect(src).toContain("idx > 0 ? 'mt-block' : undefined")
  })
})
