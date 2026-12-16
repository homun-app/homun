import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, statfsSync } from 'node:fs'
import {
  CHUNK,
  type ChatFile,
  type PrivateSource,
  type Attachment,
  type Packet,
  type Submission,
  type Transfer,
  type TransferResult
} from '../../shared/attachments'
import { accepted } from '../../shared/preview-formats'
import { extension, MiB } from '../../shared/sheets/model'
import { fileOfItem, readDocument, LIBRARY_FILE_MAX_BYTES } from '../agent/library'
import { parseMentions } from '../agent/group-turns'
import { db, getAgent, dataDir } from './db'
import { deliveryTransaction } from './delivery'
import { getGroup, groupMemberIds, addGroupMessage } from './groups'
import { enqueueJob } from './jobs'
import { getLibraryItem } from './library'

function deny(): never {
  throw Error('Attachment unavailable')
}
function checkSpace(bytes: number) {
  const stats = statfsSync(dataDir())
  if (stats.bavail * stats.bsize < 2 * bytes + 256 * MiB) deny()
}
function active(group: number) {
  const g = getGroup(group)
  if (!g || g.deleted_at !== null || g.archived_at !== null) deny()
  return g
}
export function recipientFor(group: number, id: string) {
  const member = getAgent(id)
  if (
    active(group).coordinator_id !== id ||
    !member ||
    member.deletedAt !== null ||
    member.archivedAt !== null ||
    !groupMemberIds(group).includes(id)
  )
    deny()
  return member
}
function library(id: string, version: number, expected?: string) {
  const item = getLibraryItem(id)
  if (!item || !Number.isSafeInteger(version) || version < 1) deny()
  let bytes: Buffer, name: string
  if (item.kind === 'document') {
    const doc = readDocument({ id, version })
    if (!doc.ok) deny()
    bytes = Buffer.from(doc.value.content)
    name = item.title.replace(/[\\/\x00-\x1f]/g, '-') + '.md'
  } else {
    const path = fileOfItem(item)
    if (!path || version !== item.currentVersion) deny()
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.size > LIBRARY_FILE_MAX_BYTES) deny()
    bytes = readFileSync(path)
    name = item.fileName!
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  if ((expected !== undefined && digest !== expected) || (item.fileSha256 && item.fileSha256 !== digest)) deny()
  return { bytes, file: { name, size: bytes.length, library: { id, version, digest } } }
}
// UI-only index. Never publish private uploads as agent-visible Library items.
export function chatFiles(): ChatFile[] {
  const rows = db()
    .prepare(
      `SELECT p.root,p.group_id,g.name,m.created_at,p.files
    FROM private_posts p JOIN groups g ON g.id=p.group_id
    JOIN group_messages m ON m.id=p.root AND m.group_id=g.id
    WHERE g.deleted_at IS NULL AND g.archived_at IS NULL ORDER BY p.root DESC`
    )
    .all()
  return rows.flatMap((row) =>
    (JSON.parse(String(row.files)) as Attachment[]).flatMap((file, index) =>
      file.source || file.library
        ? []
        : [
            {
              group: Number(row.group_id),
              team: String(row.name),
              createdAt: Number(row.created_at),
              root: Number(row.root),
              index,
              file
            }
          ]
    )
  )
}

function original(group: number, source: PrivateSource, name: string, size: number) {
  const { root, index } = source
  if (!Number.isSafeInteger(root) || !Number.isSafeInteger(index) || index < 0) deny()
  const row = db().prepare('SELECT files FROM private_posts WHERE group_id=? AND root=?').get(group, root)
  const file: Attachment = row && JSON.parse(String(row.files))[index]
  if (!file || file.library || file.source || file.name !== name || file.size !== size) deny()
  return { name, size, source: { root, index } }
}

export function packetMap(group: number) {
  const packets = new Map<number, Packet>()
  for (const row of db()
    .prepare(`SELECT p.*,j.status AS state FROM private_posts p LEFT JOIN jobs j ON j.id=p.job WHERE group_id=?`)
    .all(group)) {
    const status =
      row.status === 'pending' && !['queued', 'leased'].includes(String(row.state)) ? 'failed' : row.status
    packets.set(Number(row.root), {
      files: JSON.parse(String(row.files)),
      name: String(row.name),
      status: status as Packet['status'],
      evidence: JSON.parse(String(row.evidence ?? '[]'))
    })
  }
  return packets
}
// Connection-local staging disappears on daemon exit. It cannot be read by a
// message or job until the entire batch has been checked and committed.
function staging(batch: string) {
  if (typeof batch !== 'string' || !/^[-a-f0-9]{36}$/.test(batch)) deny()
  db().exec(`CREATE TEMP TABLE IF NOT EXISTS staged_files (
 batch TEXT, gid INTEGER, recipient TEXT, ordinal INTEGER, pos INTEGER, data BLOB, created INTEGER,
 PRIMARY KEY(batch,ordinal,pos)) WITHOUT ROWID`)
}
function discard(group: number, batch: string) {
  db().prepare('DELETE FROM staged_files WHERE gid=? AND batch=?').run(group, batch)
}
export function transfer(q: Transfer): TransferResult {
  const { group } = q
  if (q.op === 'discard') {
    staging(q.batch)
    discard(group, q.batch)
    return null
  }
  active(group)
  if (!Number.isSafeInteger(q.offset) || q.offset < 0 || q.offset % CHUNK) deny()
  if (q.op === 'write') {
    staging(q.batch)
    recipientFor(group, q.recipient)
    if (
      !Number.isInteger(q.index) ||
      q.index < 0 ||
      q.index >= 100 ||
      q.offset >= 512 * MiB ||
      typeof q.data !== 'string' ||
      q.data.length > Math.ceil(CHUNK / 3) * 4
    )
      deny()
    const data = Buffer.from(q.data, 'base64')
    if (!data.length || data.length > CHUNK || data.toString('base64') !== q.data) deny()
    checkSpace(data.length)
    const now = Date.now()
    if (!q.offset)
      db()
        .prepare('DELETE FROM staged_files WHERE created<?')
        .run(now - 3600000)
    if (Number(db().prepare('SELECT count(*) n FROM staged_files').get()?.n) >= 4196) deny()
    db()
      .prepare('INSERT INTO staged_files VALUES(?,?,?,?,?,?,?)')
      .run(q.batch, group, q.recipient, q.index, q.offset, data, now)
    return null
  }
  if (q.op === 'library') {
    const { bytes, file } = library(q.id, q.version, q.digest)
    return { file, data: bytes.subarray(q.offset, q.offset + CHUNK).toString('base64') }
  }
  if (q.op !== 'read' || !Number.isInteger(q.index)) deny()
  const row = db().prepare('SELECT files FROM private_posts WHERE group_id=? AND root=?').get(group, q.root)
  const file: Attachment = row && JSON.parse(String(row.files))[q.index]
  if (!file || q.offset >= file.size) deny()
  return { file, data: chunk(q.root, q.index, file, q.offset).toString('base64') }
}
function chunk(root: number, index: number, file: Attachment, offset: number) {
  if (file.source) ({ root, index } = file.source)
  const ref = file.library
  if (ref) return library(ref.id, ref.version, ref.digest).bytes.subarray(offset, offset + CHUNK)
  const data = db()
    .prepare('SELECT data FROM private_chunks WHERE root=? AND ordinal=? AND pos=?')
    .get(root, index, offset)?.data
  if (!(data instanceof Uint8Array)) deny()
  return Buffer.from(data)
}
export function contents(root: number, index: number, file: Attachment) {
  const ref = file.library
  if (ref) return library(ref.id, ref.version, ref.digest).bytes
  const parts = []
  for (let pos = 0; pos < file.size; pos += CHUNK) parts.push(chunk(root, index, file, pos))
  return Buffer.concat(parts)
}
export function sendAttachments(group: number, text: string, { recipient, batch, files }: Submission) {
  staging(batch)
  const member = recipientFor(group, recipient)
  if (!text.trim() || !Array.isArray(files) || !files.length || files.length > 100) deny()
  const mentions = parseMentions(
    text,
    groupMemberIds(group).map((id) => ({ id, name: getAgent(id)?.name ?? id }))
  )
  if (mentions.all || mentions.ids.some((id) => id !== recipient)) deny()
  return deliveryTransaction(db(), () => {
    let total = 0
    const checked = files.map(({ name, size, library: ref, source }, index): Attachment => {
      if (
        typeof name !== 'string' ||
        name.length > 512 ||
        /[\\/\x00-\x1f]/.test(name) ||
        !accepted.includes(extension(name)) ||
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > 512 * MiB ||
        (total += size) > 2048 * MiB
      )
        deny()
      if (source && !ref) return original(group, source, name, size)
      if (ref) {
        const { file } = library(ref.id, ref.version, ref.digest)
        if (file.size !== size || file.name !== name || file.library.digest !== ref.digest) deny()
        return file
      }
      let next = 0
      for (const part of db()
        .prepare(
          'SELECT pos,length(data) n FROM staged_files WHERE batch=? AND gid=? AND recipient=? AND ordinal=? ORDER BY pos'
        )
        .all(batch, group, recipient, index)) {
        if (part.pos !== next) deny()
        next += Number(part.n)
      }
      if (next !== size) deny()
      return { name, size }
    })
    checkSpace(checked.reduce((sum, f) => sum + (f.library || f.source ? 0 : f.size), 0))
    const { id } = addGroupMessage({
      groupId: group,
      authorKind: 'user',
      authorName: 'user',
      authorId: null,
      text,
      depth: 0
    })
    checked.forEach((f, i) => {
      if (!f.library && !f.source)
        db()
          .prepare(
            'INSERT INTO private_chunks SELECT ?,ordinal,pos,data FROM staged_files WHERE batch=? AND gid=? AND recipient=? AND ordinal=?'
          )
          .run(id, batch, group, recipient, i)
    })
    const now = Date.now()
    const job = enqueueJob(db(), {
      kind: 'group-turn',
      agentId: recipient,
      payload: { groupId: group, attachmentRoot: id },
      now,
      runAt: now
    })
    if (!job) deny()
    db()
      .prepare(
        "INSERT INTO private_posts(root,group_id,recipient,name,files,status,job) VALUES(?,?,?,?,?,'pending',?)"
      )
      .run(id, group, recipient, member.name, JSON.stringify(checked), job.id)
    discard(group, batch)
    return id
  })
}
