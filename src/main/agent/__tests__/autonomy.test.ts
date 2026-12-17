import { describe, expect, it } from 'vitest'
import { autonomyDecision, botMode } from '../autonomy'
import type { AutoReviewAction } from '../auto-review'
import { readFileSync } from 'node:fs'

const action = (tool: string): AutoReviewAction => ({ tool, neverAuto: false, untrustedTurn: false })
describe('shared bot autonomy', () => {
  it('inherits account policy, scopes overrides to one owner and ignores legacy signup grants', () => {
    const data = new Map<string, unknown>([['approvals.mode', 'ask'], ['signup.a', 'free']])
    const settings = { getSetting<T>(key: string, value: T): T { return data.has(key) ? data.get(key) as T : value } }
    expect(botMode(settings, 'a')).toBe('ask')
    data.set('approvals.bot.a', 'auto')
    data.set('approvals.mode', 'never')
    expect(botMode(settings, 'a')).toBe('auto')
    expect(botMode(settings, 'b')).toBe('never')
    data.set('approvals.bot.a', 'invalid')
    expect(botMode(settings, 'a')).toBe('ask')
    data.delete('approvals.bot.a')
    expect(botMode(settings, 'a')).toBe('never')
  })
  it.each(['write-file', 'browser_click', 'computer_act', 'run-command', 'mcp__office__edit', 'future_tool'])('applies the same decision to %s', tool => {
    const a = action(tool)
    expect(autonomyDecision('ask', a)).toBe('ask')
    expect(autonomyDecision('auto', a)).toBe('review')
    expect(autonomyDecision('auto', a, { verifiedRequest: true })).toBe('allow')
    expect(autonomyDecision('never', a)).toBe('allow')
    for (const mode of ['ask', 'auto', 'never'] as const) {
      expect(autonomyDecision(mode, a, { blocked: true, verifiedRequest: true })).toBe('deny')
      expect(autonomyDecision(mode, a, { requiresPerson: true, verifiedRequest: true })).toBe('ask')
      expect(autonomyDecision(mode, { ...a, untrustedTurn: true })).toBe('ask')
      expect(autonomyDecision(mode, action('mcp__shop__checkout'))).toBe('ask')
    }
  })
  it('does not turn a draft into an outbound message in full access', () => {
    expect(autonomyDecision('never', action('draft_external'), { reviewOnly: true })).toBe('ask')
  })
  it('keeps individual mode reads and reviewer selection out of tool branches', () => {
    const source = readFileSync(new URL('../turn/steps.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/signupMode|approvalMode\b|approvals\.mode|reviewWithConfiguredModel\(/)
  })
})
