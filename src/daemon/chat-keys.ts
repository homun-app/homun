import { randomBytes } from 'node:crypto'
import { existsSync, realpathSync, writeFileSync, openSync, fstatSync, readFileSync, closeSync, unlinkSync, fsyncSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chatConfig, enableChatProtection, readChat, sealChat } from '../main/store/chat-protection'
import { loadChatKey, protectChatKey } from './master-keys'

export class ChatLocked extends Error {
  constructor() { super('Chat locked') }
}

export interface ChatDialogs {
  save(): Promise<string | undefined>
  select(recovery: boolean): Promise<string | undefined>
  confirm(): Promise<boolean>
  invalid(): Promise<void>
}

const header = 'Homun recovery v1\n'
function readRecovery(file: string) {
  const fd = openSync(file, 'r')
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size !== header.length + 44) throw Error('Invalid recovery file')
    const value = readFileSync(fd, 'utf8')
    if (!value.startsWith(header)) throw Error('Invalid recovery file')
    const bytes = Buffer.from(value.slice(header.length), 'base64')
    if (header + bytes.toString('base64') !== value || bytes.length !== 32) throw Error('Invalid recovery file')
    return bytes
  } finally { closeSync(fd) }
}

function verify(key: Buffer, proof: string) {
  if (key.length !== 32 || readChat(key, 'check', Buffer.from(proof, 'base64')) !== 'homun-chat-v1') throw Error('Chat locked')
  return key
}

function recover(file: string, wrapped: string, proof: string) {
  const raw = readChat(readRecovery(file), 'recovery', Buffer.from(wrapped, 'base64'))
  return verify(Buffer.from(raw, 'base64'), proof)
}

let preparing = false
export async function chatProtection(db: DatabaseSync, profile: string, action: unknown, dialogs?: ChatDialogs) {
  if (chatConfig(db)) return 'active'
  if (!dialogs) return 'unavailable'
  if (preparing) return 'busy'
  if (action !== 'enable') return 'off'
  preparing = true
  try {
    const key = randomBytes(32)
    const device = await protectChatKey(key)
    const recovery = randomBytes(32)
    const wrapped = sealChat(recovery, 'recovery', key.toString('base64')).toString('base64')
    const proof = sealChat(key, 'check', 'homun-chat-v1').toString('base64')
    const dest = await dialogs.save()
    if (!dest) return 'off'
    const path = relative(realpathSync(profile), realpathSync(dirname(dest)))
    if (path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)) return 'location'
    const fd = openSync(dest, 'wx', 0o600)
    try {
      writeFileSync(fd, header + recovery.toString('base64'))
      fsyncSync(fd)
    } finally { closeSync(fd) }
    const selected = await dialogs.select(false)
    if (!selected) return 'cancelled'
    if (!recover(selected, wrapped, proof).equals(key)) throw Error('Invalid recovery file')
    if (!await dialogs.confirm()) return 'cancelled'
    enableChatProtection(db, key, JSON.stringify({ version: 1, device, wrapped, proof }))
    return 'active'
  } catch { return 'failed' }
  finally { preparing = false }
}

// Called under the daemon lock before migrations, scheduling or any UI RPC.
export async function unlockChats(dir: string, dialogs?: ChatDialogs) {
  const marker = join(dir, 'chat-recovery.pending')
  if (existsSync(marker)) unlinkSync(marker)
  const file = join(dir, 'sandbot.db')
  if (!existsSync(file)) return
  const db = new DatabaseSync(file, { readOnly: true })
  let config
  try { config = chatConfig(db) } finally { db.close() }
  if (config === null) return
  const fields = JSON.parse(config)
  if (fields.version !== 1) throw Error('Unknown chat protection version')
  try {
    return { key: verify(await loadChatKey(fields.device), fields.proof), config }
  } catch {
    if (!dialogs) throw Error('Chat locked')
  }
  writeFileSync(marker, '', { flag: 'wx', mode: 0o600 })
  try {
    for (;;) {
      const file = await dialogs.select(true)
      if (!file) throw Error('Chat locked')
      let key
      try { key = recover(file, fields.wrapped, fields.proof) }
      catch { await dialogs.invalid(); continue }
      const next = JSON.stringify({ ...fields, device: await protectChatKey(key) })
      const store = new DatabaseSync(join(dir, 'sandbot.db'))
      try {
        if (store.prepare('UPDATE chat_protection SET config=? WHERE id=1 AND config=?').run(next, config).changes !== 1) throw Error('Chat changed')
      } finally { store.close() }
      return { key, config: next }
    }
  } catch { throw new ChatLocked() } finally { unlinkSync(marker) }
}
