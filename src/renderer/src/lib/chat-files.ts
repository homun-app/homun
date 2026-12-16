import type { ChatFile, PrivateSource } from '../../../shared/attachments'
import type { GroupMessageInfo, LibraryItemInfo } from '../../../shared/types'
import { accepted } from '../../../shared/preview-formats'
import { extension } from '../../../shared/sheets/model'

export type FileSource = PrivateSource | Pick<LibraryItemInfo, 'id' | 'currentVersion'>
export interface FileRow {
  key: string
  name: string
  mine: boolean
  author: string
  version: number
  createdAt: number
  source: FileSource
  message?: number
  libraryId?: string
  latest?: LibraryItemInfo
  previous?: FileRow
}
export function fileKey(source: FileSource) {
  return 'root' in source ? source.root + ':' + source.index : source.id + ':' + source.currentVersion
}
export function privateRow(row: ChatFile): FileRow {
  const { root, index, team, createdAt, file } = row
  return {
    key: fileKey(row),
    name: file.name,
    mine: true,
    author: team,
    createdAt,
    version: 1,
    source: { root, index },
    message: root
  }
}
export function libraryRow(item: LibraryItemInfo, author: string): FileRow {
  return {
    key: fileKey(item),
    name: item.fileName || item.title + '.md',
    mine: false,
    author,
    createdAt: item.createdAt,
    version: item.currentVersion,
    source: item,
    libraryId: item.id
  }
}
export function readable(item: LibraryItemInfo) {
  return item.kind === 'document' || (item.kind === 'file' && accepted.includes(extension(item.fileName ?? '')))
}
export function conversationFiles(messages: GroupMessageInfo[], items: LibraryItemInfo[]) {
  const byId = new Map(items.filter(readable).map((item) => [item.id, item]))
  const rows = new Map<string, FileRow>()
  for (const m of messages) {
    if (m.authorKind === 'artifact') {
      try {
        const payload = JSON.parse(m.text)
        const item = payload.kind === 'document' && byId.get(payload.id)
        if (item) rows.set(fileKey(item), { ...libraryRow(item, m.authorName), message: m.id })
      } catch {
        /* Older display-only messages may contain plain text. */
      }
    }
    m.packet?.files.forEach((file, index) => {
      const ref = file.library
      const source = file.source ?? { root: m.id, index }
      const key = fileKey(ref ? { id: ref.id, currentVersion: ref.version } : source)
      if (rows.has(key)) return
      rows.set(key, {
        key,
        name: file.name,
        createdAt: m.createdAt,
        version: ref?.version ?? 1,
        mine: true,
        author: '',
        message: m.id,
        source,
        libraryId: ref?.id,
        latest: ref && byId.get(ref.id)
      })
    })
  }
  return [...rows.values()].sort((a, b) => b.createdAt - a.createdAt)
}

export function libraryFilesForChat(
  files: FileRow[],
  items: LibraryItemInfo[],
  authors: Map<string, string>,
  fallback: string
) {
  const latestShared = new Map<string, FileRow>()
  for (const row of files)
    if (row.libraryId && !latestShared.has(row.libraryId)) latestShared.set(row.libraryId, row)
  return [
    ...files.filter((row) => !row.libraryId),
    ...items.map((item) => {
      const match = latestShared.get(item.id)
      if (match?.version === item.currentVersion) return match
      return {
        ...libraryRow(item, authors.get(item.authorAgentId) ?? fallback),
        previous: match,
        message: match?.message
      }
    })
  ].sort((a, b) => b.createdAt - a.createdAt)
}
