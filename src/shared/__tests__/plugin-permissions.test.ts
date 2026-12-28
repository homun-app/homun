// PL2 (fase plugin): i selettori delle Autorizzazioni scrivono le regole
// PER STRUMENTO che esistono già (permissions: always_allow /
// needs_approval / blocked) — niente modelli nuovi. Pure: leggere la regola
// effettiva di uno strumento e costruire la configurazione nuova dopo una
// scelta (un upsert, la specifica vince; tornare al default toglie la
// specifica inutile).
import { describe, expect, it } from 'vitest'
import type { PermissionMode, PermissionsConfig } from '../types'
import { changePermissions, ruleInForce, toolModeInForce, toolRuleOf, DEFAULT_PERMISSIONS_FOR_TEST } from '../permissions-tools'

const base = DEFAULT_PERMISSIONS_FOR_TEST

describe('PL2: toolRuleOf — la regola effettiva di uno strumento', () => {
  it('nessuna regola specifica → il default (o la regola mcp__* larga)', () => {
    expect(toolRuleOf(base, 'mcp__srv__search')).toBe('needs_approval')
    const withMcp: PermissionsConfig = { default: 'needs_approval', rules: [{ tool: 'mcp__*', pattern: '*', mode: 'always_allow' }] }
    expect(toolRuleOf(withMcp, 'mcp__srv__search')).toBe('always_allow')
  })

  it('la regola SPECIFICA dello strumento vince sulle larghe', () => {
    const cfg: PermissionsConfig = {
      default: 'needs_approval',
      rules: [
        { tool: 'mcp__*', pattern: '*', mode: 'always_allow' },
        { tool: 'mcp__srv__write_thing', pattern: '*', mode: 'blocked' }
      ]
    }
    expect(toolRuleOf(cfg, 'mcp__srv__write_thing')).toBe('blocked')
    expect(toolRuleOf(cfg, 'mcp__srv__other')).toBe('always_allow')
  })
})

const withToolRule = (cfg: PermissionsConfig, tool: string, mode: PermissionMode): PermissionsConfig => changePermissions(cfg, { rules: [{ tool, pattern: '*', mode }] })

describe('PL2: la scelta del selettore scrive la regola', () => {
  it('scegliere «Consenti sempre» aggiunge la regola specifica always_allow', () => {
    const next = withToolRule(base, 'mcp__srv__search', 'always_allow')
    expect(next.rules).toContainEqual({ tool: 'mcp__srv__search', pattern: '*', mode: 'always_allow' })
    expect(toolRuleOf(next, 'mcp__srv__search')).toBe('always_allow')
  })

  it('cambiare idea SOSTITUISCE la regola specifica (niente doppioni)', () => {
    const once = withToolRule(base, 'mcp__srv__search', 'always_allow')
    const twice = withToolRule(once, 'mcp__srv__search', 'blocked')
    const rules = twice.rules.filter((r) => r.tool === 'mcp__srv__search')
    expect(rules).toEqual([{ tool: 'mcp__srv__search', pattern: '*', mode: 'blocked' }])
    expect(toolRuleOf(twice, 'mcp__srv__search')).toBe('blocked')
  })

  it('gli altri strumenti e le altre regole non si toccano', () => {
    const cfg: PermissionsConfig = { default: 'needs_approval', rules: [{ tool: 'run-command', pattern: 'git *', mode: 'always_allow' }] }
    const next = withToolRule(cfg, 'mcp__srv__search', 'always_allow')
    expect(next.rules).toContainEqual({ tool: 'run-command', pattern: 'git *', mode: 'always_allow' })
    expect(next.rules).toHaveLength(2)
  })

  it('scegliere il valore generale scrive comunque la regola: una più larga non decide al suo posto', () => {
    const wide: PermissionsConfig = { default: 'needs_approval', rules: [{ tool: 'mcp__*', pattern: '*', mode: 'always_allow' }] }
    expect(toolRuleOf(withToolRule(wide, 'mcp__srv__search', 'needs_approval'), 'mcp__srv__search')).toBe('needs_approval')
  })

  it('puts the strictest rule of a command first, takes one away alone, and refuses a rule that changed meanwhile', () => {
    const run = (pattern: string, mode: PermissionMode) => ({ tool: 'run-command', pattern, mode })
    const cfg: PermissionsConfig = { default: 'needs_approval', rules: [run('*', 'needs_approval'), run('git', 'always_allow'), run('rm', 'blocked')] }
    const next = changePermissions(cfg, { rules: [{ ...run('git push', 'blocked'), seen: 'always_allow' }] })
    expect(next.rules.map((r) => r.pattern)).toEqual(['*', 'git push', 'rm', 'git'])
    expect(changePermissions(next, { rules: [{ ...run('git push', 'blocked'), mode: null }] }).rules).toHaveLength(3)
    expect(() => changePermissions(cfg, { rules: [{ ...run('rm', 'always_allow'), seen: 'needs_approval' }] })).toThrow()
    expect(() => changePermissions(cfg, { rules: [{ ...run('git status', 'blocked'), seen: 'always_allow' }] })).not.toThrow()
    expect(() => changePermissions({ ...cfg, rules: [run('git *', 'blocked')] }, { rules: [{ ...run('git status', 'blocked'), seen: 'blocked' }] })).not.toThrow()
    expect(changePermissions(cfg, { default: 'blocked' })).toEqual({ ...cfg, default: 'blocked' })
  })
})

describe('the rule in force for a command', () => {
  it('is the first written among those that cover it, as in the engine', () => {
    const cfg: PermissionsConfig = { default: 'needs_approval', rules: [{ tool: 'run-command', pattern: 'git', mode: 'blocked' }, { tool: 'run-command', pattern: 'git status', mode: 'needs_approval' }] }
    expect(ruleInForce(cfg, { tool: 'run-command', pattern: 'git status' })).toBe('blocked')
    expect(ruleInForce({ ...cfg, rules: [...cfg.rules].reverse() }, { tool: 'run-command', pattern: 'git status' })).toBe('needs_approval')
  })
})

describe('toolModeInForce: the card shows what the engine does', () => {
  const read = 'mcp__shop__list_orders'
  it('a read-only tool of a catalogue plugin passes without asking, until the person chooses', () => {
    expect(toolModeInForce(base, read, 'always_allow')).toBe('always_allow')
    expect(toolModeInForce(withToolRule(base, read, 'needs_approval'), read, 'always_allow')).toBe('needs_approval')
  })
  it('a wide block wins over the declaration and over a narrower yes', () => {
    const cfg: PermissionsConfig = { default: 'needs_approval', rules: [{ tool: 'mcp__*', pattern: '*', mode: 'blocked' }, { tool: read, pattern: '*', mode: 'always_allow' }] }
    expect(toolModeInForce(cfg, read, 'always_allow')).toBe('blocked')
  })
  it('without a declaration the wide rules decide', () => {
    expect(toolModeInForce(base, read, null)).toBe('needs_approval')
    expect(toolModeInForce({ default: 'needs_approval', rules: [{ tool: 'mcp__*', pattern: '*', mode: 'always_allow' }] }, read)).toBe('always_allow')
  })
})

it('a rule behind a stricter one on the same command can still be changed and removed, not one that changed meanwhile', () => {
  const rule = (pattern: string, mode: 'always_allow' | 'needs_approval' | 'blocked') => ({ tool: 'run-command', pattern, mode })
  const cfg = { default: 'needs_approval' as const, rules: [rule('git', 'blocked'), rule('git push', 'needs_approval')] }
  expect(changePermissions(cfg, { rules: [{ tool: 'run-command', pattern: 'git push', mode: null, seen: 'needs_approval' }] }).rules).toEqual([rule('git', 'blocked')])
  expect(changePermissions(cfg, { rules: [{ tool: 'run-command', pattern: 'git push', mode: 'always_allow', seen: 'needs_approval' }] }).rules).toEqual([rule('git', 'blocked'), rule('git push', 'always_allow')])
  expect(() => changePermissions(cfg, { rules: [{ tool: 'run-command', pattern: 'git push', mode: null, seen: 'always_allow' }] })).toThrow('changed meanwhile')
})
