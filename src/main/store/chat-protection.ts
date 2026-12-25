import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

const keys = new WeakMap<DatabaseSync, Buffer>()
const scope = (table: string, owner: unknown, id: unknown, field = 'body') =>
  JSON.stringify(['homun-chat-v1', table, owner, id, field])

export function sealChat(key: Buffer, aad: string, value: string): Buffer {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(aad))
  return Buffer.concat([nonce, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()])
}

export function readChat(key: Buffer, aad: string, value: Uint8Array): string {
  if (value.length < 28) throw Error('Invalid chat record')
  const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12))
  decipher.setAAD(Buffer.from(aad))
  decipher.setAuthTag(value.subarray(-16))
  return Buffer.concat([decipher.update(value.subarray(12, -16)), decipher.final()]).toString()
}

export function openChatText(db: DatabaseSync, table: 'entries' | 'group_messages', owner: string | number, id: number, raw: unknown): string {
  if (typeof raw === 'string') return raw // unprotected database or tool name
  const key = keys.get(db)
  if (!key || !(raw instanceof Uint8Array)) throw Error('Chat locked')
  return readChat(key, scope(table, owner, id), raw)
}

// Leave routing, queue references and status fields available to SQL. Never
// silently treat an unverified envelope as an existing protected value.
function transform(key: Buffer, table: string, owner: unknown, id: unknown, raw: string, encrypt: boolean): string {
  const fields = table === 'jobs' ? ['text','message','brief'] :
    ['message','call','arguments','text','resultText','input','prompt','preview','summary','note']
  const object = JSON.parse(raw)
  if (!object || typeof object !== 'object') return raw
  for (const field of fields) {
    if (!Object.hasOwn(object, field)) continue
    const aad = scope(table, owner, id, field)
    const value = object[field]
    if (encrypt && typeof value?.homunSealed !== 'string') {
      object[field] = { homunSealed: sealChat(key, aad, JSON.stringify(value)).toString('base64') }
    } else {
      if (typeof value?.homunSealed !== 'string' || Object.keys(value).length !== 1) throw Error('Invalid chat metadata')
      const decoded = readChat(key, aad, Buffer.from(value.homunSealed, 'base64'))
      if (!encrypt) object[field] = JSON.parse(decoded)
    }
  }
  return JSON.stringify(object)
}

export function openChatMeta(db: DatabaseSync, agent: string, id: number, raw: string): string {
  const key = keys.get(db)
  return key ? transform(key, 'entries', agent, id, raw, false) : raw
}

export function openJobPayload(db: DatabaseSync, agent: string, id: number, raw: string): Record<string, unknown> {
  const key = keys.get(db)
  return JSON.parse(key ? transform(key, 'jobs', agent, id, raw, false) : raw)
}

export function chatConfig(db: DatabaseSync): string | null {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_protection'").get()) return null
  const row = db.prepare('SELECT config FROM chat_protection WHERE id=1').get()
  if (typeof row?.config !== 'string') throw Error('Chat configuration missing')
  return row.config
}

export function chatLengthExpression(db: DatabaseSync) {
  return keys.has(db) ? 'chat_length(agent_id,id,content)' : 'length(content)'
}

export function attachChatKey(db: DatabaseSync, key: Buffer): void {
  if (key.length !== 32) throw Error('Invalid chat key')
  db.exec('PRAGMA recursive_triggers=OFF')
  db.function('chat_length', (owner, id, raw) => {
    const text = openChatText(db, 'entries', String(owner), Number(id), raw)
    return Array.from(text.split('\0', 1)[0]).length
  })
  db.function('chat_body', (table, owner, id, raw) => {
    if (typeof raw !== 'string') throw Error('Expected chat text')
    return sealChat(key, scope(String(table), owner, id), raw)
  })
  db.function('chat_fields', (table, owner, id, raw) =>
    raw === null ? null : transform(key, String(table), owner, id, String(raw), true))
  keys.set(db, key)
}

const plans = [
  ['entries', 'content,meta', `content=CASE WHEN NEW.kind='tool-call' OR typeof(NEW.content)='blob' THEN NEW.content
    ELSE chat_body('entries',NEW.agent_id,NEW.id,NEW.content) END,
    meta=chat_fields('entries',NEW.agent_id,NEW.id,NEW.meta)`, 'content=content'],
  ['group_messages', 'text', "text=chat_body('group_messages',NEW.group_id,NEW.id,NEW.text)", 'text=text'],
  ['jobs', 'payload_json', "payload_json=chat_fields('jobs',NEW.agent_id,NEW.id,NEW.payload_json)", 'payload_json=payload_json']
]

// INSERT assigns the final row id before invoking the UPDATE trigger. SQLite
// excludes the same trigger from re-entry. Older writers lack these functions
// and fail instead of adding readable messages to a protected store.
export function enableChatProtection(db: DatabaseSync, key: Buffer, config: string): void {
  if (chatConfig(db)) throw Error('Chat protection already active')
  db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE')
  try {
    attachChatKey(db, key)
    db.exec('CREATE TABLE chat_protection(id INTEGER PRIMARY KEY CHECK(id=1),config TEXT NOT NULL)')
    db.prepare('INSERT INTO chat_protection VALUES(1,?)').run(config)
    for (const [table, columns, assignments, touch] of plans) {
      db.exec(`CREATE TRIGGER protect_${table} AFTER UPDATE OF ${columns} ON ${table}
        BEGIN UPDATE ${table} SET ${assignments} WHERE id=NEW.id; END;
        CREATE TRIGGER protect_new_${table} AFTER INSERT ON ${table}
        BEGIN UPDATE ${table} SET ${touch} WHERE id=NEW.id; END;
        UPDATE ${table} SET ${touch}`)
    }
    db.exec('COMMIT')
  } catch (error) {
    keys.delete(db)
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)') } catch { /* Historical copies can remain. */ }
}
