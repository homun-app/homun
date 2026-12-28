// What a team made and what was given to it, newest first, for the right column.
import type { GroupMessageInfo, LibraryItemInfo } from '../../../shared/types'
import { conversationFiles, type FileRow } from './chat-files'

export interface TeamArtifact {
  key: string
  name: string
  /** empty when the person added it */
  author: string
  at: number
  /** made after the last thing the person asked */
  fresh: boolean
  /** the message it came with */
  message?: number
  /** how it opens beside the chat; without it, the chat goes to its message */
  row?: FileRow
  item: Pick<LibraryItemInfo, 'id' | 'kind' | 'title' | 'updatedAt'> & Partial<LibraryItemInfo>
}

export function teamArtifacts(messages: GroupMessageInfo[], items: LibraryItemInfo[]): TeamArtifact[] {
  const asked = Math.max(0, ...messages.filter((m) => m.authorKind === 'user').map((m) => m.createdAt))
  const known = new Map(items.map((i) => [i.id, i]))
  const all: TeamArtifact[] = conversationFiles(messages, items).map((row) => {
    const item = row.libraryId ? known.get(row.libraryId) : undefined
    const at = item && !row.mine ? item.updatedAt : row.createdAt
    return {
      key: row.key, name: item?.title ?? row.name, author: row.mine ? '' : row.author, at, fresh: !row.mine && at > asked, message: row.message, row,
      item: item ?? { id: row.key, kind: 'file', title: row.name, fileName: row.name, updatedAt: at }
    }
  })
  // a file left in the shared folder is not in the Library: only its message knows it
  const paths = new Map<string, TeamArtifact>()
  for (const m of messages) {
    if (m.authorKind !== 'artifact') continue
    let p: { kind?: string; title?: string; path?: string }
    try { p = JSON.parse(m.text) as typeof p } catch { continue }
    if (p.kind !== 'file' || !p.path) continue
    const name = p.title || p.path.split('/').pop()!
    paths.set(p.path, { key: 'file:' + p.path, name, author: m.authorName, at: m.createdAt, fresh: m.createdAt > asked, message: m.id,
      item: { id: p.path, kind: 'file', title: name, fileName: name, updatedAt: m.createdAt } })
  }
  return [...all, ...paths.values()].sort((a, b) => b.at - a.at)
}
