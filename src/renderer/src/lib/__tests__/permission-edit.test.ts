// The rules written from Settings, judged by the engine's own gate for commands.
import { describe, expect, it } from 'vitest'
import type { PermissionMode, PermissionsConfig } from '../../../../shared/types'
import { analyzeCommand } from '../../../../main/agent/shell-ast'
import { runCommandVerdict } from '../../../../main/agent/permission-rules'
import { toolRuleOf } from '../../../../shared/permissions-tools'
import { loosens, modeNow, withRule, withoutRule } from '../permission-edit'

const config = (all: PermissionMode, ...rules: Array<[string, PermissionMode]>): PermissionsConfig => ({
  default: 'needs_approval',
  rules: [{ tool: 'run-command', pattern: '*', mode: all }, { tool: 'web_fetch', pattern: '*', mode: 'always_allow' },
    ...rules.map(([pattern, mode]) => ({ tool: 'run-command', pattern, mode }))]
})
const command = (pattern: string, mode: PermissionMode) => ({ tool: 'run-command', pattern, mode })
const verdict = async (line: string, cfg: PermissionsConfig): Promise<string> =>
  runCommandVerdict(await analyzeCommand(line), [], cfg.rules, cfg.default).kind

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
    expect(modeNow(config('blocked'), command('curl', 'blocked'))).toBe('blocked')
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
    expect(withoutRule(cfg, command('curl', 'blocked'))).toEqual(config('needs_approval', ['rm', 'blocked']))
  })
})
