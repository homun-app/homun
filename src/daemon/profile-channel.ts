import { revokeProfileUsageSender } from '../main/store/profile-usage'
import type { ProfileRevocation, UsageRevocation } from './profile-supervisor'
import type { Duplex } from 'node:stream'
import type { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { deliveryTransaction } from '../main/store/delivery'
import { pendingApprovalsAll } from '../main/store/approvals-center'
import { getEntries } from '../main/store/db'
import { profileSession } from './profile-session'
import { parseMessage } from './rpc'
import type { WsRpcServer } from './ws-server'

// One dedicated synthetic bot per profile. No local UI, routines or other issuers.
// Enrollment is a separate trusted operation. A missing grant never enrolls itself.
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
export function enrollProfile(db: DatabaseSync, agent: string, token: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS profile_grant (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1), agent TEXT NOT NULL REFERENCES agents(id),
    fingerprint TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0)`)
  db.prepare('INSERT INTO profile_grant(singleton,agent,fingerprint) VALUES(1,?,?)').run(agent, digest(token))
}

// One shared SQLite handle per dedicated runtime. Until the intent commits,
// only this process can remember a failed request. The supervisor must retry.
const unsavedRevocations = new WeakSet<DatabaseSync>()

// Record intent separately. A crash during cleanup must not re-enable a grant
// or let the worker reclaim its jobs. Run before starting a dedicated runtime.
function ensureIntentTable(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS profile_revocation (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1), agent TEXT NOT NULL, fingerprint TEXT NOT NULL)`)
}

export function recoverProfileRevocation(db: DatabaseSync, request: ProfileRevocation | null) {
  // Only an explicit null means no outstanding request from the parent.
  if (request !== null && (!request || typeof request.agent !== 'string' || !request.agent ||
      typeof request.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(request.fingerprint)))
    throw Error('DENIED')
  ensureIntentTable(db)
  if (request) {
    const { agent, fingerprint } = request
    deliveryTransaction(db, () => {
      if (!db.prepare(`INSERT OR IGNORE INTO profile_revocation
        SELECT singleton, agent, fingerprint FROM profile_grant WHERE agent=? AND fingerprint=?`)
        .run(agent, fingerprint).changes &&
        !db.prepare('SELECT 1 FROM profile_revocation WHERE agent=? AND fingerprint=?').get(agent, fingerprint))
        throw Error('DENIED')
    })
    // From here the committed row blocks all channels and the worker.
    unsavedRevocations.delete(db)
  }
  deliveryTransaction(db, () => {
    const row = db.prepare('SELECT agent, fingerprint FROM profile_revocation').get()
    if (!row) return
    const { agent, fingerprint } = row
    if (!db.prepare('UPDATE profile_grant SET revoked=1 WHERE agent=? AND fingerprint=?').run(agent, fingerprint).changes)
      throw Error('DENIED')
    db.prepare(`DELETE FROM jobs WHERE agent_id=? AND kind='user-message'
      AND status IN ('queued','leased') AND id IN
      (SELECT job FROM chat_receipts WHERE agent=? AND nonce GLOB 'profile_*')`).run(agent, agent)
    db.exec('DELETE FROM profile_revocation')
  })
}

// The parent may have lost the acknowledgement after commit. Validate
// the whole batch against the enrolled profile, even if chat was revoked.
export function recoverUsageRevocations(db: DatabaseSync,
  requests: readonly UsageRevocation[]) {
  if (!Array.isArray(requests)) throw Error('DENIED')
  for (const request of requests) {
    if (!request || typeof request.sender !== 'string' || !/^[a-f0-9]{64}$/.test(request.sender) || typeof request.requestId !== 'string' ||
        request.requestId.length !== 36 || typeof request.agent !== 'string' || !request.agent ||
        request.agent.includes('\0') || typeof request.fingerprint !== 'string' ||
        !/^[a-f0-9]{64}$/.test(request.fingerprint) ||
        !db.prepare('SELECT 1 FROM profile_grant WHERE singleton=1 AND agent=? AND fingerprint=?')
          .get(request.agent, request.fingerprint)) throw Error('DENIED')
  }
  for (const request of requests) revokeProfileUsageSender(db, request.sender)
}

// Dedicated profile only. The intent outlives a failed cleanup and is cleared
// atomically with the revoked grant and removal of outstanding profile jobs.
export function profileWorkAllowed(db: DatabaseSync) {
  const pending = db.prepare('SELECT 1 FROM profile_revocation LIMIT 1')
  return () => {
    try { return !unsavedRevocations.has(db) && !pending.get() }
    catch { return false }
  }
}

export function profileChannel(db: DatabaseSync, agent: string, token: string, stream: Duplex,
  methods: WsRpcServer['methods'], beforeDelivery?: () => Promise<void>) {
  ensureIntentTable(db)
  const grant = db.prepare(`SELECT 1 FROM profile_grant WHERE agent=? AND fingerprint=? AND revoked=0
    AND NOT EXISTS (SELECT 1 FROM profile_revocation)`)
  const fingerprint = digest(token)
  const ownsGrant = !!db.prepare('SELECT 1 FROM profile_grant WHERE agent=? AND fingerprint=?')
    .get(agent, fingerprint)
  const valid = () => !unsavedRevocations.has(db) && !!grant.get(agent, fingerprint)
  const pending = () => pendingApprovalsAll().filter(row => row.agentId === agent)
  const session = profileSession(agent, token, valid() ? ['history','submit','decide','watch'] : [],
    async (command, current) => {
      if (!current() || !valid()) throw Error('DENIED')
      switch (command.kind) {
        case 'submit': return methods['chat:send']([agent, command.text, [], null, 'profile_'+command.nonce])
        case 'decide': {
          if (!pending().some(row => row.approvalId === command.ticket)) throw Error('DENIED')
          methods['approvals:resolve']([agent, command.ticket, command.allow ? 'allow' : 'deny', 'once', 'center'])
          return true
        }
        case 'history': {
          const entries = getEntries(agent).filter(e => e.role === 'user' || e.role === 'assistant')
            .map(({role,content}) => ({role,content}))
          const tickets = pending().map(({approvalId,tool}) => ({approvalId,tool}))
          await beforeDelivery?.()
          return {entries,tickets}
        }
        default: throw Error('DENIED')
      }
    })
  let connection: ReturnType<typeof session.open> | undefined
  // A partial JSON line cannot be replaced with a denial. Drop the socket
  // on revocation or a competing frame. Never enqueue the whole history in libuv.
  let partial: Buffer | undefined
  let sealed: { key: Buffer, receipt: string } | undefined
  let deferredHint = false
  function discard() {
    sealed?.key.fill(0)
    sealed = undefined
  }
  function close() {
    discard()
    connection?.close()
    partial = undefined
    stream.off('drain', resume)
    stream.destroy()
  }
  function writeFrame(bytes: Buffer) {
    const block = 16 * 1024
    for (let offset = 0; offset < bytes.length; offset += block) {
      if (!stream.write(bytes.subarray(offset, offset + block))) {
        partial = bytes.subarray(offset + block)
        stream.once('drain', resume)
        return
      }
    }
  }
  function resume() {
    const rest = partial
    partial = undefined
    try {
      if (!rest || !stream.writable || !valid()) return close()
      writeFrame(rest)
    } catch { close() }
  }
  function send(value: unknown) {
    if (partial || !stream.writable || stream.writableNeedDrain) return close()
    writeFrame(Buffer.from(JSON.stringify(value) + '\n'))
  }
  // A drain only says that the OS accepted the bytes. Require the random
  // trailer back on this connection before releasing a fresh per-response key.
  function protect(value: unknown) {
    if (sealed) return close()
    const iv = randomBytes(12)
    const key = randomBytes(32)
    const receipt = randomBytes(32).toString('hex')
    sealed = { key, receipt }
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(receipt))
    const data = cipher.update(JSON.stringify(value), 'utf8', 'base64') + cipher.final('base64')
    send({ iv: iv.toString('base64'), data, tag: cipher.getAuthTag().toString('base64'), receipt })
  }
  function hint() {
    if (sealed) deferredHint = true
    else if (valid()) send({changed:true})
  }
  async function receive(raw: string) {
    if (partial || stream.destroyed) return close()
    if (sealed) {
      // Fail synchronously: another line in this same chunk must not win.
      let ack: { receipt?: unknown } | null
      try { ack = JSON.parse(raw) } catch { return close() }
      if (ack?.receipt !== sealed.receipt || Object.keys(ack).length !== 1 || !connection || !valid())
        return close()
      // The key write is the irreversible delivery point. No async gap.
      send({ key: sealed.key.toString('base64'), receipt: sealed.receipt })
      discard()
      if (deferredHint) {
        deferredHint = false
        hint()
      }
      return
    }
    const msg = parseMessage(raw)
    if (msg && 'hello' in msg) {
      connection?.close()
      connection = undefined
      if (valid()) {
        try { connection = session.open(raw, hint) }
        catch { /* uniform rejection */ }
      }
      return send({ok:!!connection})
    }
    if (!msg || !('method' in msg) || !connection || !valid()) return send({ok:false})
    try {
      await connection.request(raw, result => {
        if (!valid()) throw Error('DENIED')
        protect({ok:true,id:msg.id,result})
      })
    } catch { if (sealed) close(); else send({ok:false}) }
  }
  let buffer = ''
  stream.setEncoding('utf8')
  stream.on('data', (part: string) => {
    buffer += part
    if (buffer.length > 65536) return close()
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) void receive(line).catch(close)
  })
  stream.on('error', close).on('end', close).on('close', close)
  return {
    changed: session.changed,
    revoke() {
      if (!ownsGrant) throw Error('DENIED')
      unsavedRevocations.add(db)
      try {
        session.replacePolicy([])
        if (sealed || partial || stream.writableLength) close()
        recoverProfileRevocation(db, { agent, fingerprint })
      } finally {
        // Stop an active turn even if cleanup rolled back. Propagate failure
        // to the supervisor so it can retry without acknowledging revocation.
        methods['chat:interrupt']([agent])
      }
    }
  }
}
