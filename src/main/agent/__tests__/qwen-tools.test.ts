// compactQwenTools: le descrizioni corte del nucleo per Qwen3.5 4B in chat
// diretta. Guardie: la mappa coincide con gli originali di toolDefs (se un
// originale cambia, il test fallisce e la mappa va riletta), il risparmio è
// reale, le regole restano, e nome, ordine, parametri, input e tool non
// riconosciuti passano identici.
import { describe, expect, it } from 'vitest'
import { compactQwenTools, QWEN_SHORT_DESCRIPTIONS } from '../qwen-tools'
import { CORE_ORDER, assembleTurnTools } from '../turn-tools'
import { toolDefs } from '../tools'
import { buildFacadeDef } from '../facades'
import type { ToolDef } from '../llm'

const byName = new Map(toolDefs.map((t) => [t.name, t]))
// il nucleo come arriva al modello in chat diretta, nell'ordine del barrel
const core = toolDefs.filter((t) => CORE_ORDER.includes(t.name))
const chars = (tools: ToolDef[]): number => tools.reduce((n, t) => n + t.description.length, 0)

// regole e vincoli che la descrizione corta DEVE conservare parola per parola
const REGOLE: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ['send_to_user', ['ONLY way to talk to the user', 'free text stays private']],
  ['message_user', ['never the final answer', 'Capped at 500 characters']],
  ['ask_user', ['ENDS the turn', 'the answer arrives as a new message', 'Prefer options over free text']],
  ['run-command', ['Always give `description`', '4–10 words in the user\'s language', 'not how', 'await_shell reads the outcome']],
  ['web_search', ['5 by default, max 10', 'If disabled or unavailable, say so in one line']],
  ['write_document', ['max 200 KB', 'with id a NEW version', '[title](lib_<id>)', 'NOT in chat']],
  ['edit_document', ['EXACT replacements', 'EXACTLY ONCE', 'ONE new version', '[title](lib_<id>)']]
]

describe('compactQwenTools: la mappa', () => {
  it('contiene solo tool del nucleo, con l\'originale che coincide con toolDefs', () => {
    expect(QWEN_SHORT_DESCRIPTIONS.size).toBeGreaterThanOrEqual(5)
    for (const [name, { original, short }] of QWEN_SHORT_DESCRIPTIONS) {
      expect(CORE_ORDER, `${name}: non è un tool del nucleo`).toContain(name)
      expect(byName.get(name)?.description, `${name}: l'originale in mappa non coincide con toolDefs`).toBe(original)
      expect(short.length, `${name}: descrizione corta vuota`).toBeGreaterThan(0)
      expect(short.length, `${name}: risparmio minimo 15 caratteri`).toBeLessThanOrEqual(original.length - 15)
    }
  })

  it('ogni tool in mappa ha le sue regole verificate, e le descrizioni corte le conservano', () => {
    expect([...REGOLE.map(([name]) => name)].sort()).toEqual([...QWEN_SHORT_DESCRIPTIONS.keys()].sort())
    for (const [name, frasi] of REGOLE) {
      const short = QWEN_SHORT_DESCRIPTIONS.get(name)?.short ?? ''
      for (const frase of frasi) expect(short, `${name}: manca "${frase}"`).toContain(frase)
    }
  })
})

describe('compactQwenTools: la funzione', () => {
  it('sul nucleo reale cambia solo la descrizione dei tool in mappa: nomi, ordine e parametri identici', () => {
    expect(core.length).toBe(CORE_ORDER.length)
    const out = compactQwenTools(core)
    expect(out).not.toBe(core)
    expect(out.map((t) => t.name)).toEqual(core.map((t) => t.name))
    const cambiati: string[] = []
    out.forEach((t, i) => {
      const orig = core[i]
      expect(Object.keys(t)).toEqual(Object.keys(orig))
      // stesso riferimento: lo schema JSON non viene mai ricopiato
      expect(t.parameters).toBe(orig.parameters)
      if (t === orig) return
      cambiati.push(t.name)
      expect(t.description).toBe(QWEN_SHORT_DESCRIPTIONS.get(orig.name)?.short)
      expect(t.description.length).toBeLessThan(orig.description.length)
    })
    expect(cambiati).toEqual(core.map((t) => t.name).filter((n) => QWEN_SHORT_DESCRIPTIONS.has(n)))
  })

  it('il risparmio è reale', () => {
    const before = chars(core)
    const after = chars(compactQwenTools(core))
    expect(before - after).toBeGreaterThanOrEqual(Math.round(before * 0.05))
  })

  it('non muta l\'input', () => {
    const copia = structuredClone(core)
    compactQwenTools(core)
    expect(core).toEqual(copia)
  })

  it('è idempotente: una seconda passata restituisce gli stessi oggetti', () => {
    const once = compactQwenTools(core)
    const twice = compactQwenTools(once)
    twice.forEach((t, i) => expect(t).toBe(once[i]))
  })

  it('array vuoto → array vuoto', () => {
    expect(compactQwenTools([])).toEqual([])
  })

  it('find_tools, MCP, terze parti, facciate (descrizione dinamica) e originali cambiati passano lo stesso oggetto', () => {
    const findTools: ToolDef = {
      name: 'find_tools',
      description: '5 tools from the "x" connector: call find_tools({group: "a"}) to load them.',
      parameters: { type: 'object', properties: { group: { type: 'string' } } }
    }
    const mcp: ToolDef = {
      name: 'mcp:server:tool',
      description: 'A third-party tool',
      parameters: { type: 'object', properties: { q: { type: 'string' } } }
    }
    const facade = buildFacadeDef('memory', [byName.get('update_memory')!, byName.get('recall_memory')!])
    expect(facade).not.toBeNull()
    // un tool del nucleo con la descrizione cambiata non è più l'originale statico
    const sendToUser = byName.get('send_to_user')!
    const runCommand = byName.get('run-command')!
    const cambiato: ToolDef = { ...sendToUser, description: `${sendToUser.description} ` }
    const dinamico: ToolDef = { ...runCommand, description: `${runCommand.description} (nota)` }
    const strumenti = [findTools, mcp, facade!, cambiato, dinamico]
    const out = compactQwenTools(strumenti)
    out.forEach((t, i) => expect(t, strumenti[i].name).toBe(strumenti[i]))
  })
})


it.each([[], ['mac']].map(activatedGroups => ({ activatedGroups })))('keeps real tools, schemas, discovery and connected accounts for $activatedGroups', ({ activatedGroups }) => {
  const input = {
    builtins: toolDefs, browserAvailable: false, browserDefs: [], activatedGroups,
    mcpToolDefs: [{ ...toolDefs[0], name: 'mcp__test__search' }],
    mcpGroupApps: {'mcp:test': ['ExampleAccount']}, maxInlineTools: 0
  }
  const full = assembleTurnTools(input)
  const short = assembleTurnTools({...input, compactTools: true})
  expect(short.deferredIndex).toEqual(full.deferredIndex)
  expect(short.activeGroups).toEqual(full.activeGroups)
  const tools = compactQwenTools(short.tools)
  expect(tools.map(t => ({...t, description:''}))).toEqual(full.tools.map(t => ({...t, description:''})))
  const index = tools.find(t => t.name === 'find_tools')!.description
  expect(index).toContain('ExampleAccount')
  for (const g of full.deferredIndex) expect(index).toContain(g.id + ':')
  expect(chars(full.tools) - chars(tools)).toBeGreaterThan(200)
})
