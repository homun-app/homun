// SC3 (fase sveglie-connettori): la pagina Plugin si aggiorna da sola dopo un
// cambio di stato dal test periodico (evento { type: 'connectors' }), senza
// doverla chiudere e riaprire. Nessuna UI nuova.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const STORE = fileURLToPath(new URL('../store.ts', import.meta.url))
const PANEL = fileURLToPath(new URL('../components/PluginPanel.tsx', import.meta.url))

describe('SC3: la pagina Plugin si aggiorna da sola sull\'evento connectors', () => {
  it('store.ts incrementa connectorsTick quando arriva l\'evento { type: "connectors" }', () => {
    const src = readFileSync(STORE, 'utf8')
    const start = src.indexOf("case 'connectors':")
    expect(start).toBeGreaterThan(-1)
    const block = src.slice(start, src.indexOf('break', start))
    expect(block).toMatch(/connectorsTick/)
  })

  it('PluginPanel.tsx ascolta connectorsTick e ricarica refreshInstalled senza riaprire la pagina', () => {
    const src = readFileSync(PANEL, 'utf8')
    expect(src).toMatch(/useStore\(\(s\)\s*=>\s*s\.connectorsTick\)/)
    expect(src).toMatch(/useEffect\([\s\S]*?connectorsTick[\s\S]*?refreshInstalled\(\)[\s\S]*?\[connectorsTick\]/)
  })
})
