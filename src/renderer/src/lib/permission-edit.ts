// What Settings › Approvals says about a permission rule before it is saved. The change itself is
// applied by the engine (`permissions:change`), one at a time, on the rules in force.
import type { PermissionMode, PermissionRule, PermissionsConfig } from '../../../shared/types'
import { ruleInForce } from '../../../shared/permissions-tools'
import { LAUNCHERS } from '../../../main/agent/launchers'

const SEVERITY: Record<PermissionMode, number> = { always_allow: 0, needs_approval: 1, blocked: 2 }

/** Would this rule let through more than today? */
export const loosens = (cfg: PermissionsConfig, rule: PermissionRule): boolean =>
  SEVERITY[rule.mode] < SEVERITY[ruleInForce(cfg, rule)]

/** `sudo` and the like start other programs: on the computer of the bots the engine asks for them whatever the rule says. */
export const alwaysAsks = (rule: PermissionRule): boolean =>
  rule.tool === 'run-command' && rule.mode === 'always_allow' && LAUNCHERS.has(rule.pattern.toLowerCase())

export interface RulesOutcome {
  /** the rules to show; null when nobody could read them */
  rules: PermissionsConfig | null
  /** not written · nobody knows what is in force now */
  error: 'save' | 'unknown' | null
}

/**
 * Sends one change and tells what to show. The engine answers with the rules after it, so a saved choice
 * needs no second reading. When it refuses, or does not answer, the rules in force are read again.
 */
export async function changeRules(
  send: () => Promise<PermissionsConfig>, read: () => Promise<PermissionsConfig>
): Promise<RulesOutcome> {
  try { return { rules: await send(), error: null } } catch {
    try { return { rules: await read(), error: 'save' } } catch { return { rules: null, error: 'unknown' } }
  }
}
