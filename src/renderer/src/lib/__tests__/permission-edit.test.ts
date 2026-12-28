// The rules written from Settings, judged by the engine's own gate for commands.
import { describe, expect, it } from 'vitest'
import type { PermissionMode, PermissionRule, PermissionsConfig } from '../../../../shared/types'
import { analyzeCommand } from '../../../../main/agent/shell-ast'
import { runCommandVerdict } from '../../../../main/agent/permission-rules'
import { changePermissions, ruleInForce, toolRuleOf } from '../../../../shared/permissions-tools'
import { changeRules, loosens, mayStillAsk } from '../permission-edit'

const config = (all: PermissionMode, ...rules: Array<[string, PermissionMode]>): PermissionsConfig => ({
  default: 'needs_approval',
  rules: [{ tool: 'run-command', pattern: '*', mode: all }, { tool: 'web_fetch', pattern: '*', mode: 'always_allow' },
    ...rules.map(([pattern, mode]) => ({ tool: 'run-command', pattern, mode }))]
})
const command = (pattern: string, mode: PermissionMode) => ({ tool: 'run-command', pattern, mode })
const verdict = async (line: string, cfg: PermissionsConfig): Promise<string> =>
  runCommandVerdict(await analyzeCommand(line), [], cfg.rules, cfg.default).kind

const withRule = (cfg: PermissionsConfig, rule: PermissionRule, seen: PermissionMode): PermissionsConfig => changePermissions(cfg, { rules: [{ ...rule, seen }] })

describe('a rule added in Settings', () => {
  it('holds for the exact command and for no other one', async () => {
    const cfg = withRule(config('needs_approval'), command('cat', 'always_allow'), 'needs_approval')
    expect(await verdict('cat a.txt', cfg)).toBe('allow')
    expect(await verdict('catx a.txt', cfg)).toBe('ask')
    expect(await verdict('ls', cfg)).toBe('ask')
    expect(await verdict('cat a.txt | ls', cfg)).toBe('ask')
    expect(toolRuleOf(cfg, 'web_fetch')).toBe('always_allow')
  })

  it('on a whole tool leaves the other tools and the rules of single commands as they were', () => {
    const before = config('needs_approval', ['rm', 'blocked'])
    const after = withRule(before, { tool: 'web_fetch', pattern: '*', mode: 'blocked' }, 'always_allow')
    expect(after.rules.filter((r) => r.tool !== 'web_fetch')).toEqual(before.rules.filter((r) => r.tool !== 'web_fetch'))
    expect(toolRuleOf(after, 'web_fetch')).toBe('blocked')
  })

  it('says when it lets through more than today, also against the wider rule', () => {
    expect(ruleInForce(config('blocked'), command('curl', 'blocked'))).toBe('blocked')
    expect(loosens(config('blocked'), command('curl', 'needs_approval'))).toBe(true)
    expect(loosens(config('needs_approval', ['curl', 'blocked']), command('curl', 'always_allow'))).toBe(true)
    expect(loosens(config('always_allow'), command('curl', 'blocked'))).toBe(false)
  })

  it('never undoes a stricter rule on part of the command, and a block wins over older permissions', async () => {
    const kept = withRule(config('needs_approval', ['git push', 'blocked']), command('git', 'always_allow'), 'needs_approval')
    expect(await verdict('git push', kept)).toBe('deny')
    expect(await verdict('git status', kept)).toBe('allow')
    const closed = withRule(config('needs_approval', ['git status', 'always_allow']), command('git', 'blocked'), 'needs_approval')
    expect(await verdict('git status', closed)).toBe('deny')
  })

  it('is refused when what was in force changed meanwhile, and taking one away touches only that one', () => {
    expect(() => withRule(config('blocked'), command('curl', 'needs_approval'), 'needs_approval')).toThrow()
    const cfg = config('needs_approval', ['curl', 'blocked'], ['rm', 'blocked'])
    const away = (seen: PermissionMode) => changePermissions(cfg, { rules: [{ tool: 'run-command', pattern: 'curl', mode: null, seen }] })
    expect(away('blocked')).toEqual(config('needs_approval', ['rm', 'blocked']))
    expect(() => away('always_allow')).toThrow()
  })

  it('knows the programs for which «always allow» still asks, as the engine does', async () => {
    for (const name of ['sudo', 'env', 'xargs']) {
      expect(mayStillAsk(command(name, 'always_allow')), name).toBe(true)
      expect(await verdict(`${name} ls`, withRule(config('needs_approval'), command(name, 'always_allow'), 'needs_approval')), name).toBe('ask')
    }
    expect(mayStillAsk(command('cat', 'always_allow'))).toBe(false)
    expect(mayStillAsk(command('sudo', 'blocked'))).toBe(false)
  })

  it('shows what the engine answered, or says that the choice was not saved, or that the rules are unknown', async () => {
    const before = config('needs_approval'), after = config('blocked')
    const no = () => Promise.reject(new Error('no'))
    expect(await changeRules(async () => after, no)).toEqual({ rules: after, error: null })
    expect(await changeRules(no, async () => before)).toEqual({ rules: before, error: 'save' })
    expect(await changeRules(no, no)).toEqual({ rules: null, error: 'unknown' })
  })
})
