// Tool del daemon — la cassaforte: i nomi dei segreti e i contatti.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import type { ToolExecResult, ToolTurnContext } from './types'

export const vaultDefs: ToolDef[] = [
  {
    name: 'list-credentials',
    description: 'Lists the vault: secret NAMES ({{secret:NAME}} in commands) and site LOGINS (id, label, origins, TOTP). Values NEVER appear; fill a login with fill_credential.',
    parameters: {
      type: 'object',
      properties: {},
      required: []
    }
  },
  {
    name: 'find_contacts',
    description: "Searches the user's contacts in the vault (name, email, phone, notes) by keywords: at most 10 results, with the values VISIBLE (they serve to write drafts, which still go through draft_external).",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords (name, email, phone)' }
      },
      required: ['query']
    }
  },
]

export async function listCredentialsTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 14 (punto 7c): i NOMI dei secret (come prima) + i login senza
  // utente né password (id, etichetta, origini, TOTP sì/no); i contatti
  // non ci sono (hanno find_contacts)
  const { listSecretNames, listLogins } = await import('../../vault')
  const names = listSecretNames()
  const logins = await listLogins()
  const lines: string[] = []
  if (names.length) lines.push('SECRET (in commands: {{secret:NAME}}):', ...names.map((n) => `- ${n}`))
  if (logins.length) {
    lines.push(
      'LOGIN (for the browser, filled with fill_credential):',
      ...logins.map((l) => `- ${l.id} · "${l.label}" · ${l.origins.join(', ')}${l.hasTotp ? ' · with TOTP' : ''}`)
    )
  }
  return {
    output: lines.length ? lines.join('\n') : '(vault empty)',
    meta: { vault: true }
  }
}

export async function findContactsTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 14 (punto 7f): valori VISIBILI (servono a scrivere bozze, che
  // passano comunque da draft_external); al massimo 10 risultati
  const query = String(input.query ?? '')
  const { searchContacts } = await import('../../vault')
  const found = await searchContacts(query)
  if (!found.length) return { output: `No contacts found for "${query.slice(0, 60)}".`, meta: {} }
  const lines = found.map((c) => {
    const bits = [
      c.emails.length ? `email: ${c.emails.join(', ')}` : '',
      c.phones.length ? `tel: ${c.phones.join(', ')}` : '',
      c.address ? `address: ${c.address}` : '',
      c.notes ? `notes: ${c.notes}` : ''
    ].filter(Boolean).join(' · ')
    return `- ${c.name} (${c.id})${bits ? ` · ${bits}` : ''}`
  })
  return { output: lines.join('\n'), meta: { contacts: found.length } }
}
