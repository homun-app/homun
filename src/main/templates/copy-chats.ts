// The conversations of a copy: what the two sides said, one line each. Steps, permission
// requests, forms and drafts to send never travel: none of them can be answered elsewhere.
import type { SendMessageMeta, TranscriptEntry } from '../../shared/types'
import { fields, text } from '../../shared/portable-role'
import { appendEntry, db, getEntries, raiseHistoryFloor } from '../store/db'
import { groupMessages, raiseTeamFloor } from '../store/groups'
import { looksSecret } from './copy-files'
import { ui } from '../ui-language'
import { uiSystemEntry } from '../agent/turn/shared'
import { UI } from '../../shared/ui-messages'

/** `by`: the key of the assistant that spoke in a team, or its name when the copy does not hold it.
 * `to`: the assistant the person was talking to beside the team chat. */
export type Said = { who: 'user' | 'bot'; text: string; at: number; by?: string; to?: string }

export const SAID_MAX_CHARS = 400_000

function saidByBot(e: TranscriptEntry): string {
  const meta = e.meta as Partial<SendMessageMeta> | null
  const m = meta?.message
  if (meta?.held === true || meta?.agentSend) return ''
  if (!m || m.type === 'text') return e.content
  if (m.type === 'widget') return [m.prompt, m.helpText ?? '', ...m.options.map(o => `- ${o.label}`)].filter(Boolean).join('\n')
  if (m.type === 'draft') return [`${m.to}${m.subject ? `: ${m.subject}` : ''}`, m.body].join('\n\n')
  if (m.type === 'images') return m.caption ?? ''
  return m.type === 'document' || m.type === 'chart' ? m.title : ''
}

/** The private chat of a bot, as its person sees it. */
export function chatOf(agentId: string): Said[] {
  return getEntries(agentId).flatMap((e): Said[] => {
    const m = e.meta ?? {}
    if (['taskId', 'groupId', 'groupChain', 'groupTurnNonce', 'missionRoot'].some(k => m[k] !== undefined && m[k] !== null)) return []
    if (e.kind === 'message' && e.role === 'user') {
      if (m.initiator || m.fromAgentId || m.retryOf !== undefined) return []
      return e.content.trim() ? [{ who: 'user', text: e.content, at: e.createdAt }] : []
    }
    const body = e.kind === 'message' && e.role === 'assistant' ? e.content : e.kind === 'send-message' ? saidByBot(e) : ''
    return body.trim() ? [{ who: 'bot', text: body, at: e.createdAt }] : []
  })
}

export function teamChatOf(groupId: number, keys: Map<string, string>): Said[] {
  // files sent to one bot, and what it answered about them, are between the two of them as well
  const files = new Map(db().prepare('SELECT root, recipient FROM private_posts WHERE group_id=?').all(groupId).map((r) => [Number(r.root), String(r.recipient)]))
  return groupMessages(groupId).flatMap((m): Said[] => {
    if ((m.author_kind !== 'user' && m.author_kind !== 'agent') || !m.text.trim()) return []
    // said to one bot alone: without that bot in the copy it would come back for the whole team to read
    const only = m.direct ?? files.get(m.root_id ?? m.id)
    const to = only ? keys.get(only) : undefined
    if (only && !to) return []
    return [{ who: m.author_kind === 'user' ? 'user' : 'bot', text: m.text, at: m.created_at, ...(to ? { to } : {}),
      ...(m.author_kind === 'agent' ? { by: keys.get(m.author_id ?? '') ?? m.author_name } : {}) }]
  })
}

/** Pasted pages bring invisible characters: they go, the words stay. Null for a text that looks like a secret. */
export function portable(raw: string, limit = SAID_MAX_CHARS): string | null {
  const clean = raw.replace(/\r\n?/g, '\n').replace(/[\p{Bidi_Control}\u200b\ufeff]|(?![\t\n])\p{Cc}/gu, '').slice(0, limit)
  if (looksSecret(clean)) return null
  try { return text(clean, limit) } catch { return null }
}

export const chatLines = (said: Said[]): string => said.map(s => JSON.stringify(s)).join('\n') + '\n'

export function checkedChat(raw: string): Said[] {
  return raw.split('\n').filter(Boolean).map(line => {
    const s: unknown = JSON.parse(line)
    fields(s, ['who', 'text', 'at', 'by', 'to'])
    if ((s.who !== 'user' && s.who !== 'bot') || !Number.isSafeInteger(s.at) || (s.at as number) < 0) throw Error('Invalid message')
    return { who: s.who, text: text(s.text, SAID_MAX_CHARS), at: s.at as number, ...(s.by !== undefined ? { by: text(s.by, 200, true) } : {}), ...(s.to !== undefined ? { to: text(s.to, 200) } : {}) }
  })
}

/** Inside the transaction of the import. `imported` marks every line: the words of a file are never a request. */
export function restoreChat(agentId: string, said: Said[]): void {
  const add = db().prepare('INSERT INTO entries(agent_id, kind, role, content, meta, created_at) VALUES(?,?,?,?,?,?)')
  const now = Date.now()
  for (const s of said) {
    const at = Math.min(s.at, now)
    const r = s.who === 'user'
      ? add.run(agentId, 'message', 'user', s.text, JSON.stringify({ imported: true }), at)
      : add.run(agentId, 'send-message', 'assistant', s.text, JSON.stringify({ imported: true, final: true, contaminated: true, message: { type: 'text', text: s.text } }), at)
    if (r.changes !== 1) throw Error('Message not saved')
  }
  appendEntry(uiSystemEntry(agentId, 'notice', ui(UI.copyChatEnd), { imported: true }))
  raiseHistoryFloor(agentId)
}

export function restoreTeamChat(groupId: number, said: Said[], ids: Map<string, string>, names: Map<string, string>): void {
  const add = db().prepare(`INSERT INTO group_messages(group_id, author_kind, author_id, author_name, text, reply_to, root_id, depth, automatic, summary, created_at, to_agent)
    VALUES(?,?,?,?,?,NULL,NULL,0,0,0,?,?)`)
  const now = Date.now()
  let last = 0
  for (const s of said) {
    const by = s.by ?? '', at = Math.min(s.at, now)
    const id = ids.get(by)
    const to = s.to === undefined ? null : ids.get(s.to)
    if (to === undefined) continue
    // An assistant the copy does not hold cannot sign a message: its name goes in the text.
    const r = s.who === 'user' ? add.run(groupId, 'user', null, 'user', s.text, at, to)
      : id ? add.run(groupId, 'agent', id, names.get(by)!, s.text, at, to)
      : add.run(groupId, 'system', null, 'system', by ? `${by}: ${s.text}` : s.text, at, to)
    if (r.changes !== 1) throw Error('Message not saved')
    last = Number(r.lastInsertRowid)
  }
  // Nobody in the team reads these as something just asked, not even who joins later.
  if (last) raiseTeamFloor(groupId, last)
}
