// The changes that Settings › Approvals makes to the permission rules, as pure functions: each one
// is applied to the rules just read from the daemon, never to the copy the page is showing.
import type { PermissionMode, PermissionRule, PermissionsConfig } from '../../../shared/types'
import { toolRuleOf } from '../../../shared/permissions-tools'

type Target = Pick<PermissionRule, 'tool' | 'pattern'>
const SEVERITY: Record<PermissionMode, number> = { always_allow: 0, needs_approval: 1, blocked: 2 }

export const sameRule = (a: Target, b: Target): boolean => a.tool === b.tool && a.pattern === b.pattern

/** What happens today to this exact tool or command: its own rule, or the wider one that covers it. */
export function modeNow(cfg: PermissionsConfig, target: Target): PermissionMode {
  return cfg.rules.find((r) => sameRule(r, target))?.mode ?? toolRuleOf(cfg, target.tool)
}

/** Would this rule let through more than today? */
export const loosens = (cfg: PermissionsConfig, rule: PermissionRule): boolean =>
  SEVERITY[rule.mode] < SEVERITY[modeNow(cfg, rule)]

/**
 * Adds or replaces one rule. For the engine «git» and «git push» are equally precise and the first
 * wins: the rules of one command are written strictest first, so a block is never undone by the order.
 * Throws when the rule in force is no longer the one the person was looking at.
 */
export function withRule(cfg: PermissionsConfig, rule: PermissionRule, seen: PermissionMode): PermissionsConfig {
  if (modeNow(cfg, rule) !== seen) throw new Error('the rule changed meanwhile')
  if (rule.tool !== 'run-command' || rule.pattern === '*') {
    const known = cfg.rules.some((r) => sameRule(r, rule))
    return { ...cfg, rules: known ? cfg.rules.map((r) => sameRule(r, rule) ? rule : r) : [...cfg.rules, rule] }
  }
  const name = rule.pattern.split(' ')[0]
  const ofCommand = (r: PermissionRule): boolean => r.tool === rule.tool && r.pattern.split(' ')[0] === name
  const own = [...cfg.rules.filter((r) => ofCommand(r) && !sameRule(r, rule)), rule].sort((a, b) => SEVERITY[b.mode] - SEVERITY[a.mode])
  return { ...cfg, rules: [...cfg.rules.filter((r) => !ofCommand(r)), ...own] }
}

export const withoutRule = (cfg: PermissionsConfig, target: Target): PermissionsConfig =>
  ({ ...cfg, rules: cfg.rules.filter((r) => !sameRule(r, target)) })
