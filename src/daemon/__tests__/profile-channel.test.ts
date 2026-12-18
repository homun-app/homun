import { createDecipheriv } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { Duplex } from 'node:stream'
import { setImmediate } from 'node:timers/promises'
import { expect, it, vi } from 'vitest'
import { JobWorker } from '../worker'
import { JOBS_DDL, enqueueJob, getJobById } from '../../main/store/jobs'
import { profileSupervisor } from '../profile-supervisor'
import { recoverUsageRevocations, recoverProfileRevocation, enrollProfile, profileChannel, profileWorkAllowed } from '../profile-channel'

vi.mock('../../main/store/approvals-center', () => ({ pendingApprovalsAll: () => [] }))
vi.mock('../../main/store/db', () => ({
  getEntries: () => [{ role: 'user', content: 'à'.repeat(20000) + 'END_MARKER' }]
}))

it.each(['resume', 'revoke', 'disconnect', 'late-revoke', 'peer-revoke', 'invalid-receipt', 'grant-change', 'malformed', 'replay'])('handles a stalled history frame on %s', async mode => {
  const db = new DatabaseSync(':memory:')
  const chunks: Buffer[] = []
  let release: (() => void) | undefined
  const stream = new Duplex({
    read() {},
    writableHighWaterMark: 16384,
    write(chunk, _, done) {
      chunks.push(chunk)
      if (chunks.length === 2) release = done
      else done()
    }
  })
  try {
    db.exec(`CREATE TABLE agents(id TEXT PRIMARY KEY);
      INSERT INTO agents VALUES ('a');
      CREATE TABLE jobs(id INTEGER, agent_id TEXT, kind TEXT, status TEXT);
      CREATE TABLE chat_receipts(agent TEXT, job INTEGER, nonce TEXT)`)
    enrollProfile(db, 'a', 'test')
    const interrupt = vi.fn()
    const channel = profileChannel(db, 'a', 'test', stream, { 'chat:interrupt': interrupt })
    stream.push('{"hello":true,"token":"test"}\n')
    stream.push('{"rpc":true,"id":1,"method":"history","params":["a"]}\n')
    await setImmediate()
    expect(chunks[0].toString()).toBe('{"ok":true}\n')
    expect(stream.writableNeedDrain).toBe(true)
    expect(chunks[1].length).toBeLessThanOrEqual(16384)
    if (mode === 'revoke') channel.revoke()
    if (mode === 'disconnect') stream.push(null)
    await setImmediate()
    release!()
    await setImmediate()
    const body = Buffer.concat(chunks.slice(1)).toString()
    expect(body).not.toContain('ààà')
    expect(body).not.toContain('END_MARKER')
    expect(body).not.toContain('"key"')
    if (mode === 'revoke' || mode === 'disconnect') {
      expect(stream.destroyed).toBe(true)
      expect(chunks).toHaveLength(2)
    } else {
      const frame = JSON.parse(body)
      const ack = JSON.stringify({ receipt: frame.receipt }) + '\n'
      const count = chunks.length
      if (mode === 'late-revoke') channel.revoke()
      if (mode === 'peer-revoke') {
        const peer = new Duplex({ read() {} })
        try {
          const other = profileChannel(db, 'a', 'test', peer, { 'chat:interrupt': interrupt })
          db.exec('PRAGMA query_only=ON')
          expect(() => other.revoke()).toThrow(/readonly/)
          db.exec('PRAGMA query_only=OFF')
          expect(profileWorkAllowed(db)()).toBe(false)
        } finally {
          peer.destroy()
        }
      }
      if (mode === 'grant-change') db.exec('UPDATE profile_grant SET revoked=1')
      if (mode === 'malformed') stream.push('{\n' + ack)
      else stream.push(mode === 'invalid-receipt' ? '{"receipt":"wrong"}\n' : ack)
      await setImmediate()
      if (mode === 'resume' || mode === 'replay') {
        const { key, receipt } = JSON.parse(Buffer.concat(chunks.slice(count)).toString())
        expect(receipt).toBe(frame.receipt)
        const decode = (value: string) => Buffer.from(value, 'base64')
        const open = (data: Buffer) => {
          const cipher = createDecipheriv('aes-256-gcm', decode(key), decode(frame.iv))
          cipher.setAAD(Buffer.from(receipt))
          cipher.setAuthTag(decode(frame.tag))
          return JSON.parse(Buffer.concat([cipher.update(data), cipher.final()]).toString())
        }
        const data = decode(frame.data)
        expect(open(data).result.entries[0].content).toBe('à'.repeat(20000) + 'END_MARKER')
        data[0] ^= 1
        expect(() => open(data)).toThrow()
        if (mode === 'replay') {
          const next = chunks.length
          stream.push('{"rpc":true,"id":2,"method":"history","params":["a"]}\n')
          await setImmediate()
          const second = JSON.parse(Buffer.concat(chunks.slice(next)).toString())
          expect(second.receipt).not.toBe(receipt)
          const beforeReplay = chunks.length
          stream.push(ack)
          await setImmediate()
          expect(stream.destroyed).toBe(true)
          expect(chunks).toHaveLength(beforeReplay)
        }
      } else {
        expect(stream.destroyed).toBe(true)
        expect(chunks).toHaveLength(count)
      }
    }
    expect(interrupt).toHaveBeenCalledTimes(mode.endsWith('revoke') ? 1 : 0)
  } finally {
    stream.destroy()
    db.close()
  }
})

it.each([
  ['DELETE ON jobs', 'resolve'], ['DELETE ON jobs', 'reject'],
  ['INSERT ON profile_revocation', 'resolve'], ['INSERT ON profile_revocation', 'reject']
])('freezes leases through failed %s and late %s', async (operation, outcome) => {
  const db = new DatabaseSync(':memory:')
  const stream = new Duplex({ read() {} })
  try {
    db.exec(JOBS_DDL + `
      CREATE TABLE agents(id TEXT PRIMARY KEY, parent_id TEXT, archived_at INTEGER, deleted_at INTEGER);
      INSERT INTO agents(id) VALUES ('a');
      CREATE TABLE chat_receipts(agent TEXT, job INTEGER, nonce TEXT);`)
    enrollProfile(db, 'a', 'test')
    const interrupt = vi.fn()
    const channel = profileChannel(db, 'a', 'test', stream, { 'chat:interrupt': interrupt })
    db.exec(`CREATE TEMP TRIGGER blocked BEFORE ${operation} BEGIN SELECT RAISE(ABORT,'blocked'); END;`)
    let now = 100
    const enqueue = () => enqueueJob(db, { agentId: 'a', kind: 'user-message', payload: {}, runAt: now, now })!
    const first = enqueue()
    const next = enqueue()
    const receipt = db.prepare("INSERT INTO chat_receipts VALUES ('a',?,?)")
    receipt.run(first.id, 'profile_first')
    receipt.run(next.id, 'profile_next')
    const receipts = () => db.prepare('SELECT * FROM chat_receipts ORDER BY job').all()
    const before = receipts()
    const calls: number[] = []
    const worker = new JobWorker(db, {
      now: () => now, maxSubagentLeases: () => 1, workAllowed: profileWorkAllowed(db),
      async runJob(job) {
        calls.push(job.id)
        if (job.id === first.id && outcome === 'reject') throw Error('interrupted')
      }
    }, vi.fn(), 10)
    worker.tick()
    expect(() => channel.revoke()).toThrow('blocked')
    expect(interrupt).toHaveBeenCalledOnce()
    await worker.drain()
    now += 20
    worker.poke()
    worker.tick()
    await worker.drain()
    expect(getJobById(db, first.id)).toMatchObject({ status: 'leased', attempts: 1 })
    expect(getJobById(db, next.id)).toMatchObject({ status: 'queued', attempts: 0 })
    expect(calls).toEqual([first.id])
    db.exec('DROP TRIGGER blocked')
    channel.revoke()
    channel.revoke()
    expect(db.prepare('SELECT * FROM jobs').all()).toEqual([])
    expect(receipts()).toEqual(before)
    // Control job from the trusted local queue, independent of the revoked grant.
    const control = enqueue()
    worker.poke()
    await worker.drain()
    worker.tick()
    await worker.drain()
    expect(calls).toEqual([first.id, control.id])
    expect(getJobById(db, control.id)).toMatchObject({ status: 'done', attempts: 1 })
  } finally {
    stream.destroy()
    db.close()
  }
})

it('requires a supervisor decision and replays only the matching grant before work', () => {
  const ledger = new DatabaseSync(':memory:')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE agents(id TEXT PRIMARY KEY);
      INSERT INTO agents VALUES ('a');
      CREATE TABLE jobs(id INTEGER, agent_id TEXT, kind TEXT, status TEXT);
      CREATE TABLE chat_receipts(agent TEXT, job INTEGER, nonce TEXT);
      INSERT INTO jobs VALUES (1,'a','user-message','queued');
      INSERT INTO chat_receipts VALUES ('a',1,'profile_first');`)
    enrollProfile(db, 'a', 'test')
    const parent = profileSupervisor('a', 'test', ledger, 'enroll')
    const lost = () => { throw Error('disconnected') }
    const clean = parent.startupRevocation()
    expect(clean).toBeNull()
    recoverProfileRevocation(db, clean)
    expect(() => parent.revoke(lost)).toThrow('disconnected')
    const first = parent.startupRevocation()!
    expect(first.agent).toBe('a')
    expect(() => recoverProfileRevocation(db, undefined as never)).toThrow('DENIED')
    expect(() => recoverProfileRevocation(db, { ...first, agent: 'b' })).toThrow('DENIED')
    expect(() => recoverProfileRevocation(db, { ...first, fingerprint: '0'.repeat(64) })).toThrow('DENIED')
    expect(db.prepare('SELECT revoked FROM profile_grant').get()).toEqual({ revoked: 0 })
    expect(db.prepare('SELECT id FROM jobs').get()).toEqual({ id: 1 })
    db.exec("CREATE TEMP TRIGGER fail BEFORE DELETE ON jobs BEGIN SELECT RAISE(ABORT,'busy'); END")
    expect(() => recoverProfileRevocation(db, first)).toThrow('busy')
    expect(profileWorkAllowed(db)()).toBe(false)
    db.exec('DROP TRIGGER fail')
    parent.revoke(() => {})
    parent.recovered(first)
    const retry = parent.startupRevocation()
    expect(retry).toEqual(first)
    recoverProfileRevocation(db, retry)
    recoverProfileRevocation(db, retry)
    parent.recovered(retry)
    expect(parent.startupRevocation()).toBeNull()
    expect(db.prepare('SELECT revoked FROM profile_grant').get()).toEqual({ revoked: 1 })
    expect(db.prepare('SELECT id FROM jobs').get()).toBeUndefined()
    expect(db.prepare('SELECT job FROM chat_receipts').get()).toEqual({ job: 1 })
  } finally {
    ledger.close()
    db.close()
  }
})

it('restores a pending revocation when the supervisor is replaced', () => {
  const ledger = new DatabaseSync(':memory:')
  try {
    const parent = profileSupervisor('a', 'test', ledger, 'enroll')
    expect(() => parent.revoke(() => { throw Error('lost') })).toThrow('lost')
    const restarted = profileSupervisor('a', 'test', ledger)
    expect(restarted.startupRevocation()).toEqual(parent.startupRevocation())
    expect(() => profileSupervisor('b', 'test', ledger)).toThrow()
    expect(() => profileSupervisor('a', 'other', ledger)).toThrow()
    expect(() => profileSupervisor('a', 'test', ledger, 'enroll')).toThrow()
  } finally {
    ledger.close()
  }
})

it('rejects missing state, uncommitted writes and stale acknowledgements', () => {
  const ledger = new DatabaseSync(':memory:')
  try {
    expect(() => profileSupervisor('a', 'test', ledger)).toThrow()
    const first = profileSupervisor('a', 'test', ledger, 'enroll')
    const send = vi.fn()
    ledger.exec('BEGIN')
    expect(() => first.revoke(send)).toThrow()
    ledger.exec('ROLLBACK; PRAGMA query_only=ON')
    expect(() => first.revoke(send)).toThrow()
    expect(send).not.toHaveBeenCalled()
    ledger.exec('PRAGMA query_only=OFF')
    first.revoke(send)
    const ticket = first.startupRevocation()
    const second = profileSupervisor('a', 'test', ledger)
    second.revoke(send)
    expect(() => first.recovered(ticket)).toThrow()
    expect(() => first.startupRevocation()).toThrow()
    const retry = second.startupRevocation()
    ledger.exec('PRAGMA query_only=ON')
    expect(() => second.recovered(retry)).toThrow()
    ledger.exec('PRAGMA query_only=OFF')
    expect(profileSupervisor('a', 'test', ledger).startupRevocation()).toEqual(ticket)
    second.recovered(retry)
    expect(profileSupervisor('a', 'test', ledger).startupRevocation()).toBeNull()
    ledger.exec('DELETE FROM supervisor_grant')
    expect(() => second.startupRevocation()).toThrow()
  } finally {
    ledger.close()
  }
})

it('retains independent accounting requests across dispatch and acknowledgement failures', () => {
  const ledger = new DatabaseSync(':memory:')
  try {
    const parent = profileSupervisor('a', 'test', ledger, 'enroll')
    const sender = 'a'.repeat(64)
    const send = vi.fn()
    ledger.exec('PRAGMA query_only=ON')
    expect(() => parent.revokeUsage(sender, send)).toThrow()
    expect(send).not.toHaveBeenCalled()
    ledger.exec('PRAGMA query_only=OFF')
    expect(() => parent.revokeUsage(sender, () => { throw Error('lost') })).toThrow('lost')
    const [old] = parent.startupUsageRevocations()
    const next = parent.revokeUsage(sender, request => request)
    const other = parent.revokeUsage('b'.repeat(64), request => request)
    parent.revoke(send)
    const resumed = profileSupervisor('a', 'test', ledger)
    expect(resumed.usageRecovered(old)).toBe(false)
    expect(() => resumed.usageRecovered({ ...next, agent: 'b' })).toThrow()
    ledger.exec('PRAGMA query_only=ON')
    expect(() => resumed.usageRecovered(next)).toThrow()
    ledger.exec('PRAGMA query_only=OFF')
    expect(resumed.startupUsageRevocations()).toEqual([next, other])
    expect(resumed.usageRecovered(next)).toBe(true)
    expect(resumed.usageRecovered(next)).toBe(false)
    expect(resumed.startupUsageRevocations()).toEqual([other])
    expect(resumed.startupRevocation()).not.toBeNull()
    ledger.exec('DROP TABLE supervisor_usage')
    expect(() => profileSupervisor('a', 'test', ledger)).toThrow()
  } finally { ledger.close() }
})

it('requires explicit accounting replay for the enrolled profile even after chat revocation', () => {
  const ledger = new DatabaseSync(':memory:')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE agents(id TEXT PRIMARY KEY);
      INSERT INTO agents VALUES ('a');
      CREATE TABLE profile_revoked_senders(sender_id TEXT PRIMARY KEY);`)
    enrollProfile(db, 'a', 'test')
    db.exec('UPDATE profile_grant SET revoked=1')
    const parent = profileSupervisor('a', 'test', ledger, 'enroll')
    const request = parent.revokeUsage('a'.repeat(64), r => r)
    expect(() => recoverUsageRevocations(db, undefined as never)).toThrow('DENIED')
    for (const bad of [{ agent: 'b' }, { fingerprint: '0'.repeat(64) }, { sender: '' }, { requestId: '' }]) {
      expect(() => recoverUsageRevocations(db, [request, { ...request, ...bad }])).toThrow('DENIED')
    }
    const rows = db.prepare('SELECT sender_id FROM profile_revoked_senders')
    expect(rows.all()).toEqual([])
    db.exec('CREATE TEMP TRIGGER skip BEFORE INSERT ON profile_revoked_senders BEGIN SELECT RAISE(IGNORE); END')
    expect(() => recoverUsageRevocations(db, [request])).toThrow('DENIED')
    db.exec('DROP TRIGGER skip')
    recoverUsageRevocations(db, [request])
    recoverUsageRevocations(db, [request])
    expect(rows.all()).toEqual([{ sender_id: request.sender }])
    expect(db.prepare('SELECT revoked FROM profile_grant').get()?.revoked).toBe(1)
  } finally { ledger.close(); db.close() }
})

it('blocks pending senders even if dispatch fails while other senders remain eligible', () => {
  const ledger = new DatabaseSync(':memory:')
  try {
    const parent = profileSupervisor('a', 'test', ledger, 'enroll')
    const query = { sender: 'a'.repeat(64), nonce: '1'.repeat(36) }
    expect(parent.checkUsage(query).allowed).toBe(true)
    expect(() => parent.revokeUsage(query.sender, () => { throw Error('offline') })).toThrow('offline')
    const resumed = profileSupervisor('a', 'test', ledger)
    expect(resumed.checkUsage(query)).toEqual({ ...query, agentId: 'a', allowed: false, epoch: expect.any(String) })
    expect(resumed.checkUsage({ ...query, sender: 'b'.repeat(64) }).allowed).toBe(true)
    ledger.exec('BEGIN')
    expect(() => resumed.checkUsage(query)).toThrow('DENIED')
    ledger.exec('ROLLBACK')
  } finally { ledger.close() }
})

it('reuses the caller ticket across lost commits, delivery and acknowledgement without rotating the epoch', () => {
  const ledger = new DatabaseSync(':memory:')
  try {
    const parent = profileSupervisor('a', 'test', ledger, 'enroll')
    const sender = 'a'.repeat(64)
    const request = parent.prepareUsageRevocation(sender)
    const epoch = () => ledger.prepare('SELECT value FROM usage_epoch.receipt_epoch').get()?.value
    const initial = epoch()
    ledger.exec("CREATE TEMP TRIGGER fail_version AFTER UPDATE ON usage_epoch.receipt_epoch BEGIN SELECT RAISE(ABORT,'rollback'); END")
    expect(() => parent.submitUsageRevocation(request)).toThrow('rollback')
    ledger.exec('DROP TRIGGER fail_version')
    expect(parent.startupUsageRevocations()).toEqual([])
    expect(epoch()).toBe(initial)
    expect(parent.submitUsageRevocation(request)).toBe('pending')
    const committed = epoch()
    expect(committed).not.toBe(initial)
    const retry = profileSupervisor('a', 'test', ledger)
    expect(retry.submitUsageRevocation({ ...request })).toBe('pending')
    for (const bad of [{ sender: 'b'.repeat(64) }, { agent: 'b' }, { fingerprint: '0'.repeat(64) },
      { requestId: 'x'.repeat(36) }]) {
      expect(() => retry.submitUsageRevocation({ ...request, ...bad })).toThrow('DENIED')
    }
    expect(retry.startupUsageRevocations()).toEqual([request])
    expect(retry.usageRecovered(request)).toBe(true)
    expect(parent.submitUsageRevocation(request)).toBe('confirmed')
    expect(parent.startupUsageRevocations()).toEqual([])
    expect(epoch()).toBe(committed)
    const second = parent.revokeUsage(sender, r => r)
    const third = parent.revokeUsage(sender, r => r)
    const latest = epoch()
    expect(retry.submitUsageRevocation(request)).toBe('confirmed')
    expect(retry.submitUsageRevocation(second)).toBe('superseded')
    expect(retry.usageRecovered(second)).toBe(false)
    expect(retry.startupUsageRevocations()).toEqual([third])
    expect(epoch()).toBe(latest)
  } finally { ledger.close() }
})

it('looks up a saved caller ticket without writing, including superseded and completed requests', () => {
  const ledger = new DatabaseSync(':memory:')
  try {
    const parent = profileSupervisor('a', 'test', ledger, 'enroll')
    const request = parent.prepareUsageRevocation('a'.repeat(64))
    const saved = { ...request }
    const lookup = () => parent.usageRevocationStatus(saved)
    ledger.exec('PRAGMA query_only=ON')
    expect(lookup()).toBeNull()
    expect(() => parent.usageRevocationStatus({ ...saved, agent: 'b' })).toThrow('DENIED')
    expect(() => parent.usageRevocationStatus({ ...saved, fingerprint: '0'.repeat(64) })).toThrow('DENIED')
    expect(() => parent.usageRevocationStatus({ ...saved, requestId: '' })).toThrow('DENIED')
    ledger.exec('PRAGMA query_only=OFF')
    expect(parent.submitUsageRevocation(saved)).toBe('pending')
    ledger.exec('PRAGMA query_only=ON')
    expect(lookup()).toBe('pending')
    expect(() => parent.usageRevocationStatus({ ...saved, sender: 'b'.repeat(64) })).toThrow('DENIED')
    ledger.exec('PRAGMA query_only=OFF')
    const newer = parent.revokeUsage(saved.sender, r => r)
    expect(parent.usageRecovered(newer)).toBe(true)
    ledger.exec('PRAGMA query_only=ON')
    expect(lookup()).toBe('superseded')
    expect(parent.usageRevocationStatus(newer)).toBe('confirmed')
    expect(parent.startupUsageRevocations()).toEqual([])
    ledger.exec('PRAGMA query_only=OFF; DROP TABLE supervisor_usage')
    expect(lookup).toThrow()
  } finally { ledger.close() }
})
