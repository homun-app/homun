// PL2 (fase plugin): i selettori della scheda «Autorizzazioni» LEGGONO e
// SCRIVONO le regole per strumento che esistono già (permissions:
// always_allow / needs_approval / blocked) — nessun modello nuovo. Modulo
// PURO condiviso: il renderer costruisce la configurazione nuova, il gate
// del daemon la applica con la stessa scala di specificità (la regola
// ESATTA dello strumento vince sulle larghe mcp__* e *).
import type { PermissionMode, PermissionsConfig, PermissionRule } from './types'

/** La base minima dei test (il default vero sta in store/db.ts getPermissions). */
export const DEFAULT_PERMISSIONS_FOR_TEST: PermissionsConfig = Object.freeze({
  default: 'needs_approval',
  rules: Object.freeze([{ tool: 'mcp__*', pattern: '*', mode: 'needs_approval' }])
}) as PermissionsConfig

/** La regola di strumento matcha? (stessa semantica di ruleToolMatches: esatta, prefisso xxx-*, '*') */
function ruleToolMatchesLite(ruleTool: string, tool: string): boolean {
  if (ruleTool === '*' || ruleTool === tool) return true
  return ruleTool.endsWith('*') && tool.startsWith(ruleTool.slice(0, -1))
}

/**
 * La regola EFFETTIVA di uno strumento: la più specifica tra quelle con
 * pattern '*' (la scala del gate: esatta 3 > prefisso 1 > '*' 0), altrimenti
 * il default della configurazione.
 */
export function toolRuleOf(cfg: PermissionsConfig, tool: string): PermissionMode {
  let best: { mode: PermissionMode; score: number } | null = null
  for (const r of cfg.rules) {
    if (r.pattern !== '*') continue
    if (!ruleToolMatchesLite(r.tool, tool)) continue
    const score = r.tool === tool ? 3 : r.tool === '*' ? 0 : 1
    if (!best || score > best.score) best = { mode: r.mode, score }
  }
  return best?.mode ?? cfg.default
}

/**
 * What really happens when a bot uses this tool of a plugin, in the order of the engine: a block
 * always wins, then a rule for this tool or its plugin, then what the engine makes of the plugin's
 * own declaration, then the wide rules.
 */
export function toolModeInForce(cfg: PermissionsConfig, tool: string, declared?: PermissionMode | null): PermissionMode {
  const matching = cfg.rules.filter((r) => ruleToolMatchesLite(r.tool, tool))
  if (matching.some((r) => r.mode === 'blocked')) return 'blocked'
  const specific = matching.find((r) => r.tool !== '*' && r.tool !== 'mcp__*')
  return specific?.mode ?? declared ?? toolRuleOf(cfg, tool)
}

/** One change to the rules: only what it names is touched. */
export interface PermissionsChange {
  /** `mode: null` takes the rule away. `seen`: what the person was looking at; if it is no longer so, nothing is written. */
  rules?: Array<{ tool: string; pattern: string; mode: PermissionMode | null; seen?: PermissionMode }>
  default?: PermissionMode
}

const SEVERITY: Record<PermissionMode, number> = { always_allow: 0, needs_approval: 1, blocked: 2 }

/** What holds today for this exact tool or command: its own rule, or the wider one that covers it. */
export function ruleInForce(cfg: PermissionsConfig, target: { tool: string; pattern: string }): PermissionMode {
  const of = (...patterns: string[]): PermissionMode | undefined => cfg.rules.find((r) => r.tool === target.tool && patterns.includes(r.pattern))?.mode
  // «git» and «git *» also cover «git push»: among them the first written wins, as in the engine
  const name = target.pattern.split(' ')[0]!
  return (target.tool === 'run-command' ? of(target.pattern, name, `${name} *`) : of(target.pattern)) ?? toolRuleOf(cfg, target.tool)
}

/**
 * Applies a change to the rules in force. The choice is always written, also when it equals the
 * default: without it a wider rule, or what a plugin says of its own tool, would decide instead.
 * Throws, and changes nothing, when a rule is no longer the one the person saw.
 */
export function changePermissions(cfg: PermissionsConfig, change: PermissionsChange): PermissionsConfig {
  let rules = [...cfg.rules]
  for (const { tool, pattern, mode, seen } of change.rules ?? []) {
    // in the list the person sees the rule itself, also when a stricter one on the same name comes before it
    const own = cfg.rules.find((r) => r.tool === tool && r.pattern === pattern)?.mode
    if (seen !== undefined && seen !== own && ruleInForce(cfg, { tool, pattern }) !== seen) throw new Error('the rule changed meanwhile')
    const at = rules.findIndex((r) => r.tool === tool && r.pattern === pattern)
    rules = rules.filter((r) => r.tool !== tool || r.pattern !== pattern)
    if (mode === null) continue
    rules.splice(at < 0 ? rules.length : at, 0, { tool, pattern, mode })
    if (tool !== 'run-command' || pattern === '*') continue
    // «git» and «git push» are equally precise and the first one wins: the strictest goes first
    const name = pattern.split(' ')[0]
    const sameName = (r: PermissionRule): boolean => r.tool === tool && r.pattern.split(' ')[0] === name
    const sorted = rules.filter(sameName).sort((a, b) => SEVERITY[b.mode] - SEVERITY[a.mode])
    rules = rules.map((r) => sameName(r) ? sorted.shift()! : r)
  }
  return { ...cfg, rules, ...(change.default ? { default: change.default } : {}) }
}
