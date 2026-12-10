// Connectors — il gate del blocco, di MANAGE_CONNECTIONS e del PROXY.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

import { stripToolkitPrefix } from '../composio-actions'
import { composioToolkitName } from '../composio-meta'
// K6 (ritocchi): composioToolkitOfSlug vive in shared (lo usa anche il renderer)
import { composioToolkitOfSlug, localizedConnectionsAction, localizedProxyRequestAction } from '../../../shared/composio-names'
import { classifyBatchAction, type ComposioBatchSeverity, batchSeverity } from './severity'
import { toolBatchOf, type ComposioBatchActions, batchActions } from './batch'
import { localizedBatchActionName, batchAppLabel } from './labels'
import { redactBatchLeaves } from './results'
import { composioActionKey } from './keys'
import { manageConnectionsEntries, manageConnectionsEntryKind } from './connections'

// ---- il gate del blocco e di MANAGE_CONNECTIONS (C2/C5, PURO) ----

/** Una regola/una grant come le vede il gate del blocco (sottoinsieme di PermissionRule). */
export interface ComposioRuleLike {
  tool: string
  mode: 'always_allow' | 'needs_approval' | 'blocked'
}

/** La fiducia del turno (C4): contaminato + toolkit già usati o approvati. */
export interface ComposioTrustInput {
  tainted: boolean
  trustedApps: readonly string[]
}

/** Un'azione del blocco come la vede la CARD (C7 punto 1). */
export interface ComposioBatchActionInfo {
  slug: string
  app: string
  action: string
  kind: ComposioBatchSeverity | 'connect'
  arguments: Record<string, unknown>
  account?: string
}

export interface ComposioGateInput {
  /** il nome completo dello strumento (mcp__<server>__COMPOSIO_…) */
  toolName: string
  args: Record<string, unknown>
  rules: readonly ComposioRuleLike[]
  /** i tool con grant «sempre» (target '*', chiavi composio-action:…) */
  grants: readonly string[]
  /** C4: la fiducia del turno (assente = non contaminato) */
  trust?: ComposioTrustInput
  /** gli slug dei toolkit collegati (per ricavare il toolkit e il nome) */
  connectedSlugs?: readonly string[]
  uiLang: 'it' | 'en'
}

export type ComposioGateOutcome =
  | { kind: 'allow'; via: 'rule' | 'grant' }
  | { kind: 'deny' }
  | {
      kind: 'ask'
      /** la severità del blocco (destructive > write > send > read) */
      severity: ComposioBatchSeverity
      actions: ComposioBatchActionInfo[]
      incomplete: boolean
      /** perché si chiede: azione non letta | voce senza nome | fiducia (C4) | regola ask */
      reason: 'action' | 'incomplete' | 'trust' | 'rule'
      /** niente «Consenti sempre» (distruttivo, incompleto, proxy, remove) */
      noAlways: boolean
      destructive: boolean
    }

/** Le azioni del blocco per la card: nomi localizzati, argomenti ripuliti, account. */
function batchActionInfos(parsed: ComposioBatchActions, connectedSlugs: readonly string[], uiLang: 'it' | 'en'): ComposioBatchActionInfo[] {
  return parsed.items
    .filter((item) => item.slug)
    .map((item) => ({
      slug: item.slug,
      app: batchAppLabel(item.slug, connectedSlugs),
      action: localizedBatchActionName(item.slug, uiLang, readableSlug(item.slug)),
      kind: classifyBatchAction(item.slug, connectedSlugs),
      arguments: redactBatchLeaves(item.arguments),
      ...(item.account ? { account: item.account } : {})
    }))
}

/** Lo slug reso leggibile: SEND_EMAIL → «Send email». */
function readableSlug(slug: string): string {
  const toolkit = composioToolkitOfSlug(slug)
  return stripToolkitPrefix(toolkit, slug)
    .toLowerCase()
    .split(/[_-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

/**
 * Il gate del blocco (C2, puro — Rakazo resolveActionApprovalForTools:482+):
 * regole e consensi si cercano PER AZIONE (chiave composio-action:<SLUG>),
 * MAI per lo strumento del blocco; una regola blocked sullo strumento del
 * blocco (o sul server, via mcp__*) blocca tutto; una regola always_allow
 * sullo strumento del blocco NON conta; il blocco è consentito da regola
 * solo se lo è OGNI azione; una voce senza nome chiede SEMPRE; decide
 * l'azione più severa; dopo la contaminazione una lettura su un toolkit
 * non ancora usato né approvato chiede (C4).
 */
export function composioBatchGate(input: ComposioGateInput): ComposioGateOutcome {
  const { toolName, args, rules, grants } = input
  const uiLang = input.uiLang
  const connectedSlugs = input.connectedSlugs ?? []
  const shape = toolBatchOf(toolName.split('__').slice(2).join('__'))!
  const parsed = batchActions(shape, args)
  // 1. il wrapper può solo BLOCCARE (regola blocked sullo strumento o mcp__*)
  if (rules.some((r) => r.mode === 'blocked' && ruleMatchesTool(r.tool, toolName))) {
    return { kind: 'deny' }
  }
  // 2. regole per azione: blocked nega tutto; always/grant consentono UNA azione
  const actionAllowed = (slug: string): boolean =>
    grants.includes(composioActionKey(slug)) ||
    rules.some((r) => r.tool === composioActionKey(slug) && r.mode === 'always_allow')
  const actionForcedAsk = (slug: string): boolean =>
    rules.some((r) => r.tool === composioActionKey(slug) && r.mode === 'needs_approval')
  for (const slug of parsed.actions) {
    if (rules.some((r) => r.tool === composioActionKey(slug) && r.mode === 'blocked')) return { kind: 'deny' }
  }
  const infos = batchActionInfos(parsed, connectedSlugs, uiLang)
  const severity = batchSeverity(infos.length ? infos.map((a) => a.kind) : ['write'])
  const ask = (reason: 'action' | 'incomplete' | 'trust' | 'rule'): ComposioGateOutcome => ({
    kind: 'ask',
    severity,
    actions: infos,
    incomplete: !parsed.complete,
    reason,
    noAlways: !parsed.complete || severity === 'destructive',
    destructive: severity === 'destructive'
  })
  // 3. una voce senza nome (o blocco vuoto): si chiede SEMPRE (Rakazo batchActions)
  if (!parsed.complete) return ask('incomplete')
  // 4. la fiducia per app (C4): letture su un toolkit NON ancora usato né
  //    approvato, dopo la contaminazione, chiedono (le altre restano libere)
  const allRead = infos.every((a) => a.kind === 'read')
  if (allRead) {
    if (infos.some((a) => actionForcedAsk(a.slug))) return ask('rule')
    if (input.trust) {
      const trusted = new Set(input.trust.trustedApps)
      const toolkits = composioTrustKeys(parsed, connectedSlugs)
      const untrusted = toolkits.filter((tk) => !trusted.has(tk))
      if (input.trust.tainted && untrusted.length > 0) return ask('trust')
    }
    return { kind: 'allow', via: 'rule' }
  }
  // 5. scritture (o miste): consentite da regola/grant solo se lo è OGNI azione
  if (parsed.actions.length > 0 && parsed.actions.every((slug) => actionAllowed(slug))) {
    return { kind: 'allow', via: grants.includes(composioActionKey(parsed.actions[0]!)) ? 'grant' : 'rule' }
  }
  return ask('action')
}

/** La regola copre lo strumento? ('*', prefisso 'x*', nome esatto) — come ruleToolMatches. */
function ruleMatchesTool(ruleTool: string, tool: string): boolean {
  if (ruleTool === '*') return true
  if (ruleTool.endsWith('*')) return tool.startsWith(ruleTool.slice(0, -1))
  return ruleTool === tool
}

/** I toolkit delle azioni di una chiamata al blocco (chiavi di fiducia C4). */
function composioTrustKeys(parsed: ComposioBatchActions, connectedSlugs: readonly string[]): string[] {
  return [...new Set(parsed.actions.map((slug) => composioToolkitOfSlug(slug, connectedSlugs)))]
}

/**
 * Il gate di COMPOSIO_MANAGE_CONNECTIONS (C5, puro): per VOCE di toolkits[] —
 * list è lettura, add è la card di collegamento, rename chiede, remove è
 * distruttiva SENZA «sempre». Decide la voce più severa; una voce senza nome
 * chiede sempre (non si vede QUALE app), tranne una `list` senza nome che
 * resta una lettura (V8: il server risponderà con l'errore «Required … name»
 * e il modello correggerà da solo).
 */
export function manageConnectionsGate(input: ComposioGateInput): ComposioGateOutcome {
  const { toolName, args, rules } = input
  if (rules.some((r) => r.mode === 'blocked' && ruleMatchesTool(r.tool, toolName))) return { kind: 'deny' }
  const entries = manageConnectionsEntries(args)
  if (entries.length === 0) {
    return {
      kind: 'ask', severity: 'write', actions: [], incomplete: true,
      reason: 'incomplete', noAlways: true, destructive: false
    }
  }
  const kinds = entries.map((e) => {
    const kind = manageConnectionsEntryKind(e.action)
    return kind === 'connect' ? ('write' as const) : kind
  })
  const severity = batchSeverity(kinds)
  // V8: solo le voci CON EFFETTI senza nome chiedono (una list senza name è una lettura)
  const unnamedBlocking = entries.some((e) => !e.named && e.action !== 'list')
  const apps = entries.filter((e) => e.named).map((e) => ({
    slug: e.name,
    app: composioToolkitName(e.name),
    // K3 (ritocchi): l'azione nella lingua della UI (add → «Collega»), mai
    // la parola del server nella card o nella riga decisa
    action: localizedConnectionsAction(e.action, input.uiLang),
    kind: manageConnectionsEntryKind(e.action),
    arguments: redactBatchLeaves(
      e.action === 'add'
        ? { toolkit: e.name }
        : { toolkit: e.name, ...(e.account_id ? { account_id: e.account_id } : {}), ...(e.alias ? { alias: e.alias } : {}) }
    )
  }))
  const ask = (reason: 'action' | 'incomplete' | 'rule'): ComposioGateOutcome => ({
    kind: 'ask',
    severity,
    actions: apps,
    incomplete: unnamedBlocking,
    reason,
    noAlways: unnamedBlocking || severity === 'destructive' || entries.some((e) => e.action === 'add'),
    destructive: severity === 'destructive'
  })
  if (unnamedBlocking) return ask('incomplete')
  if (kinds.every((k) => k === 'read')) return { kind: 'allow', via: 'rule' }
  return ask('action')
}

/**
 * Il gate di COMPOSIO_PROXY_EXECUTE (C3, puro): una richiesta HTTP grezza
 * all'API di un'app — SEMPRE card, MAI «Consenti sempre»; per i metodi
 * diversi da GET la card lo dice (kind write). Conta come scrittura del
 * toolkit per la fiducia (C4: il chiamante registra il toolkit).
 */
export function proxyExecuteGate(input: ComposioGateInput): ComposioGateOutcome {
  const { toolName, args, rules } = input
  if (rules.some((r) => r.mode === 'blocked' && ruleMatchesTool(r.tool, toolName))) return { kind: 'deny' }
  const method = typeof args.method === 'string' ? args.method.toUpperCase() : 'GET'
  const toolkit = typeof args.toolkit_slug === 'string' ? args.toolkit_slug : ''
  const endpoint = typeof args.endpoint === 'string' ? args.endpoint : ''
  return {
    kind: 'ask',
    severity: method === 'GET' || method === 'HEAD' ? 'read' : 'write',
    actions: [{
      slug: 'PROXY',
      app: composioToolkitName(toolkit || 'app'),
      // K3 (ritocchi): «Gmail · Richiesta diretta GET /…», mai «PROXY»
      action: localizedProxyRequestAction(method, endpoint, input.uiLang),
      kind: method === 'GET' || method === 'HEAD' ? 'read' : 'write',
      arguments: redactBatchLeaves({
        ...(toolkit ? { toolkit_slug: toolkit } : {}),
        ...(typeof args.endpoint === 'string' ? { endpoint: args.endpoint } : {}),
        method,
        ...(Array.isArray(args.parameters) ? { parameters: args.parameters } : {}),
        ...(args.body !== undefined ? { body: args.body } : {})
      })
    }],
    incomplete: false,
    reason: 'action',
    noAlways: true,
    destructive: false
  }
}
