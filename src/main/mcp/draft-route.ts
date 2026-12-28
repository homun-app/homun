import { isDeepStrictEqual } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { getSetting } from '../store/db'
import type { McpServerConfig } from './index'
import { serverOfToolName } from './slug'

export function readDraftServers(): McpServerConfig[] {
  return getSetting<McpServerConfig[]>('mcp.servers', [])
}

// In-process only. Never include a command, argument or credential in a draft.
const revisions = new Map<string, symbol>()
export function invalidateDraftRoute(id: string): void {
  revisions.delete(id)
}

// A display rename is immaterial only with an unchanged, pinned tool slug.
export function sameDraftConfig(a: McpServerConfig | undefined, b: McpServerConfig | undefined): boolean {
  if (!a || !b || needsDraftRevision(a) || a.draftRevision !== b.draftRevision) return false
  return isDeepStrictEqual(destination(a), destination(b))
}

export type DraftRoute = (name: string, clientConfig?: McpServerConfig, clientCredentials?: string) => boolean

export function reviewRoute(registry: Pick<typeof import('./index'), 'serversForAgent'>,
  name: string, agent: string, parent?: string): DraftRoute | undefined {
  if (!name.startsWith('mcp__')) return undefined
  const initial = serverOfToolName(readDraftServers(), name)
  if (!initial) return () => false
  const credentials = credentialRevision(initial.id)
  const id = initial.id
  const revision = revisions.get(id) ?? Symbol()
  revisions.set(id, revision)
  const matches = (cfg?: McpServerConfig) => !!cfg && cfg.id === id && !cfg.needsAuth &&
    sameDraftConfig(initial, cfg) && registry.serversForAgent([cfg], agent, parent).length === 1
  return (tool, clientConfig, clientCredentials) => name === tool && credentialRevision(id) === credentials &&
    (!clientConfig || clientCredentials === credentials) && revisions.get(id) === revision &&
    matches(serverOfToolName(readDraftServers(), name)) && (!clientConfig || matches(clientConfig))
}

export function manual(cfg: McpServerConfig): boolean {
  return cfg.transport === 'stdio' && !cfg.box && !cfg.source && !cfg.catalogId
}

export function needsDraftRevision(cfg: McpServerConfig): boolean {
  return !(typeof cfg.draftRevision === 'string' && cfg.draftRevision.length > 0)
}

function destination(cfg: McpServerConfig) {
  const { draftRevision, firstOkAt, egress, ...rest } = cfg
  return JSON.parse(JSON.stringify({ ...rest, name: cfg.toolSlug ? undefined : cfg.name, egress: egress && { ...egress, installedAt: undefined } }))
}

// Only ciphertext is fingerprinted. Never store a digest of a raw credential.
// An OAuth access renews itself every hour or so, for the same account: its tokens do not count.
// A new sign-in does, because each one seals a new verifier. Without a verifier everything counts.
export function credentialRevision(id: string): string {
  let row = getSetting<Record<string, Record<string, unknown>>>('connectors.secrets', {})[id]
  if (row?.['oauth.verifier']) {
    const { 'oauth.tokens': _renewed, ...rest } = row
    row = rest
  }
  return createHash('sha256').update(JSON.stringify(row ?? null)).digest('hex')
}

export function assignDraftRevision(cfg: McpServerConfig, previous?: McpServerConfig): McpServerConfig {
  const same = previous && !needsDraftRevision(previous) && isDeepStrictEqual(destination(previous), destination(cfg))
  return { ...cfg, draftRevision: same ? previous.draftRevision : randomUUID() }
}

export function bindDraft(servers: McpServerConfig[], tool: string, agent: string) {
  const cfg = serverOfToolName(servers, tool)
  if (!cfg) return {}
  return { draftBinding: { agent, tool, server: cfg.id, revision: cfg.draftRevision ?? null, credentials: credentialRevision(cfg.id) } }
}
