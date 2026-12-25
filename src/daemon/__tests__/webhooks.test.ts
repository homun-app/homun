// Test dei webhook dei trigger (fase 6): endpoint locale POST /hooks/<id>
// con Authorization: Bearer <token per routine>. Su server HTTP reale in
// loopback: token sbagliato → 401, corpo oltre 64 KB → 413, routine assente
// o in pausa → 404, richiesta valida → job 'routine-run' accodato con
// l'evento nel payload. Store reale su directory temporanea.
import { describe, expect, it, beforeAll, beforeEach, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const { setDataDir, dataDir, db, createRoutine, updateRoutine } = await import('../../main/store/db')
const { handleWebhook, WEBHOOK_MAX_BODY } = await import('../webhooks')
const { listJobs } = await import('../../main/store/jobs')
import type { RoutineTrigger } from '../../shared/types'

let server: Server
let base: string
const TRIGGER: RoutineTrigger = { type: 'webhook', token: 'token-di-prova' }
let routineId: number

beforeAll(async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-hooks-test-'))
  setDataDir(dir)
  dataDir()
  db()
  server = createServer((req, res) => {
    if (req.headers['x-test-drop-response']) {
      const writeHead = res.writeHead.bind(res)
      res.writeHead = (code: number) => {
        res.destroy()
        return writeHead(code)
      }
    }
    void handleWebhook(req, res, { db: db(), emit: () => undefined, now: () => Date.now() })
      .then((handled) => { if (!handled) res.destroy() })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(dataDir(), { recursive: true, force: true })
})

beforeEach(() => {
  db().exec('DELETE FROM jobs')
  db().exec('DELETE FROM routines')
  routineId = createRoutine('agent_w', 'Hook', 'gestisci l\'evento', '0 0 1 1 *', {
    trigger: TRIGGER
  }).id
})

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  })

describe('webhook dei trigger', () => {
  it('token sbagliato o assente → 401, nessun job', async () => {
    expect((await post(`/hooks/${routineId}`, { a: 1 })).status).toBe(401)
    expect((await post(`/hooks/${routineId}`, { a: 1 }, { authorization: 'Bearer sbagliato' })).status).toBe(401)
    expect(listJobs(db())).toHaveLength(0)
  })

  it('corpo oltre 64 KB → 413, nessun job', async () => {
    const big = 'x'.repeat(WEBHOOK_MAX_BODY + 1)
    const res = await post(`/hooks/${routineId}`, big, { authorization: `Bearer ${TRIGGER.token}` })
    expect(res.status).toBe(413)
    expect(listJobs(db())).toHaveLength(0)
  })

  it('routine inesistente o non-webhook → 404', async () => {
    expect((await post('/hooks/99999', { a: 1 }, { authorization: `Bearer ${TRIGGER.token}` })).status).toBe(404)
    const plain = createRoutine('agent_w', 'NoHook', 'x', '0 0 1 1 *')
    expect((await post(`/hooks/${plain.id}`, { a: 1 }, { authorization: `Bearer ${TRIGGER.token}` })).status).toBe(404)
  })

  it('routine in pausa → 404 (il trigger non scatta finché è ferma)', async () => {
    updateRoutine(routineId, { enabled: 0 })
    const res = await post(`/hooks/${routineId}`, { a: 1 }, { authorization: `Bearer ${TRIGGER.token}` })
    expect(res.status).toBe(404)
    expect(listJobs(db())).toHaveLength(0)
  })

  it('richiesta valida → 200 e job routine-run con l\'evento nel payload', async () => {
    const res = await post(`/hooks/${routineId}`, { hello: 'world' }, { authorization: `Bearer ${TRIGGER.token}` })
    expect(res.status).toBe(200)
    const jobs = listJobs(db())
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.kind).toBe('routine-run')
    expect(jobs[0]!.agent_id).toBe('agent_w')
    // fase 17c correzioni (D1): titolo inglese per il modello + kind per la bolla UI
    expect(jobs[0]!.payload.event).toMatchObject({ source: 'webhook', kind: 'webhook', title: 'Webhook received', data: { hello: 'world' } })
    expect(jobs[0]!.payload.routineId).toBe(routineId)
  })

  it('corpo non JSON: entra come testo grezzo nell\'evento', async () => {
    const res = await post(`/hooks/${routineId}`, 'solo testo', {
      authorization: `Bearer ${TRIGGER.token}`,
      'content-type': 'text/plain'
    })
    expect(res.status).toBe(200)
    expect(listJobs(db())[0]!.payload.event).toMatchObject({ data: 'solo testo' })
  })

  it('solo POST: una GET sullo stesso path non è un webhook (connessione chiusa)', async () => {
    await expect(fetch(`${base}/hooks/${routineId}`)).rejects.toThrow()
  })
})

describe('webhook: identità esplicita per routine', () => {
  const auth = { authorization: `Bearer ${TRIGGER.token}` }
  const headers = { ...auth, 'Idempotency-Key': 'order-42' }
  const send = () => post(`/hooks/${routineId}`, 'same', headers)

  it('retains the receipt when the filter changes before dispatch', async () => {
    const { makeJobRunner } = await import('../run-job')
    const { JobWorker } = await import('../worker')
    expect((await send()).status).toBe(200)
    expect(JSON.stringify(listJobs(db()))).not.toContain(TRIGGER.token)
    updateRoutine(routineId, { trigger: { ...TRIGGER, onlyWhen: { field: 'status', equals: 'open' } } })
    let calls = 0
    const worker = new JobWorker(db(), { now: Date.now, runJob: makeJobRunner(db(), async () => { calls++ }) }, () => {})
    worker.tick()
    await worker.drain()
    expect(calls).toBe(0)
    expect(listJobs(db())[0]?.status).toBe('done')
    updateRoutine(routineId, { trigger: TRIGGER })
    expect(await (await send()).json()).toEqual({ ok: true, duplicate: true })
    expect(listJobs(db())).toHaveLength(1)
  })

  it('consegne concorrenti e sequenziali hanno un solo job, anche dopo pulizia della coda', async () => {
    const replies = await Promise.all([send(), send(), send()])
    expect(replies.map(r => r.status)).toEqual([200, 200, 200])
    expect(listJobs(db())).toHaveLength(1)
    db().exec('DELETE FROM jobs')
    expect(await (await send()).json()).toEqual({ ok: true, duplicate: true })
    expect(listJobs(db())).toHaveLength(0)
    expect((await post(`/hooks/${routineId}`, 'changed', headers)).status).toBe(409)
    expect(listJobs(db())).toHaveLength(0)
  })

  it('la perdita della risposta HTTP dopo il commit non duplica il lavoro', async () => {
    await expect(post(`/hooks/${routineId}`, 'same', { ...headers, 'x-test-drop-response': '1' })).rejects.toThrow()
    expect(listJobs(db())).toHaveLength(1)
    expect(await (await send()).json()).toEqual({ ok: true, duplicate: true })
    expect(listJobs(db())).toHaveLength(1)
  })

  it('errore di scrittura → 503 senza conferma né perdita del prossimo tentativo', async () => {
    db().exec("CREATE TEMP TRIGGER fail_queue BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT, 'queue failed'); END")
    try {
      expect((await send()).status).toBe(503)
      expect(listJobs(db())).toHaveLength(0)
    } finally {
      db().exec('DROP TRIGGER fail_queue')
    }
    expect((await send()).status).toBe(200)
    expect(listJobs(db())).toHaveLength(1)
  })

  it('non unisce routine, chiavi o consegne prive di identità', async () => {
    const other = createRoutine('agent_w', 'Altro', 'p', '', { trigger: TRIGGER })
    await send()
    await post(`/hooks/${other.id}`, 'same', headers)
    await post(`/hooks/${routineId}`, 'same', { ...auth, 'Idempotency-Key': 'order-43' })
    await post(`/hooks/${routineId}`, 'same', auth)
    await post(`/hooks/${routineId}`, 'same', auth)
    expect(listJobs(db())).toHaveLength(5)
  })

  it('rifiuta chiavi vuote o eccessive e verifica il token anche sui duplicati', async () => {
    for (const key of ['', 'a'.repeat(256 + 1)]) {
      expect((await post(`/hooks/${routineId}`, 'same', { ...auth, 'Idempotency-Key': key })).status).toBe(400)
    }
    await send()
    expect((await post(`/hooks/${routineId}`, 'same', { ...headers, authorization: 'Bearer wrong' })).status).toBe(401)
    expect(listJobs(db())).toHaveLength(1)
  })
})

describe('webhook: ripresa durevole', () => {
  it('senza risposta dopo il commit, una nuova connessione ritrova la ricevuta fino alla scadenza', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const { acceptWebhook, RECEIPT_MS } = await import('../../main/store/delivery')
    const { enqueueJob } = await import('../../main/store/jobs')
    const file = join(dataDir(), 'sandbot.db')
    const submit = (conn: ReturnType<typeof db>, at: number) =>
      acceptWebhook(conn, routineId, 'opaque-key', Buffer.from('payload'), at, () =>
        enqueueJob(conn, { agentId: 'agent_w', kind: 'routine-run', payload: { routineId }, now: at, runAt: at }))
    const first = new DatabaseSync(file)
    try {
      expect(submit(first, 1)).toBe('accepted')
    } finally {
      first.close()
    }
    const second = new DatabaseSync(file)
    try {
      expect(submit(second, RECEIPT_MS)).toBe('duplicate')
      expect(listJobs(second)).toHaveLength(1)
      expect(submit(second, RECEIPT_MS + 1)).toBe('accepted')
      expect(listJobs(second)).toHaveLength(2)
    } finally {
      second.close()
    }
  })

  it('un errore sulla ricevuta annulla il job e consente di riprovare', async () => {
    const { acceptWebhook } = await import('../../main/store/delivery')
    const { enqueueJob } = await import('../../main/store/jobs')
    const submit = () => acceptWebhook(db(), routineId, 'key', Buffer.from('a'), 1, () =>
      enqueueJob(db(), { agentId: 'agent_w', kind: 'routine-run', payload: { routineId }, now: 1, runAt: 1 }))
    db().exec("CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON webhook_receipts BEGIN SELECT RAISE(ABORT, 'receipt failed'); END")
    try {
      expect(submit).toThrow('receipt failed')
      expect(listJobs(db())).toHaveLength(0)
    } finally {
      db().exec('DROP TRIGGER fail_receipt')
    }
    expect(submit()).toBe('accepted')
    expect(listJobs(db())).toHaveLength(1)
  })
})

it('acknowledges filtered deliveries, scopes retries to each hook and only queues matches', async () => {
  const { triggerShapeErrors } = await import('../../shared/triggers')
  const hook = (field: string, equals: string) => ({ type: 'webhook' as const, token: TRIGGER.token, onlyWhen: { field, equals } })
  const a = hook('order.country', 'IT')
  updateRoutine(routineId, { trigger: a })
  const other = createRoutine('agent_w', 'Urgent', 'check', '0 0 1 1 *', { trigger: hook('labels.0.urgent', 'true') })
  const ids = [routineId, other.id]
  const send = (id: number, body: unknown, key?: string) => post('/hooks/' + id, body, {
    authorization: 'Bearer ' + TRIGGER.token, ...(key ? { 'Idempotency-Key': key } : {})
  })
  const row = (country: string, urgent: boolean) => ({ order: { country }, labels: [{ urgent }] })
  const both = row(' it ', true)
  for (const id of ids) {
    const pair = await Promise.all([send(id, both, 'one'), send(id, both, 'one')])
    expect(await Promise.all(pair.map(r => r.json()))).toContainEqual({ ok: true, duplicate: true })
    expect((await send(id, both, 'two')).status).toBe(200)
    expect((await send(id, row('IT', false))).status).toBe(200)
    expect((await send(id, row('DE', true))).status).toBe(200)
    expect(await (await send(id, row('DE', false), 'skip')).json()).toEqual({ ok: true })
    expect((await send(id, both, 'skip')).status).toBe(409)
    await send(id, 'text')
    await send(id, { order: { country: ['IT'] } })
  }
  for (const id of ids) expect(listJobs(db()).filter(j => j.payload.routineId === id)).toHaveLength(3)
  const { DatabaseSync } = await import('node:sqlite')
  const { acceptWebhook } = await import('../../main/store/delivery')
  const reopened = new DatabaseSync(join(dataDir(), 'sandbot.db'))
  try {
    for (const id of ids) {
      const retry = (body: unknown) => acceptWebhook(reopened, id, 'one', Buffer.from(JSON.stringify(body)), Date.now(),
        () => { throw Error('unexpected replay') })
      expect(retry(both)).toBe('duplicate')
      expect(retry({ ...both, price: 99 })).toBe('conflict')
    }
  } finally { reopened.close() }
  updateRoutine(routineId, { trigger: TRIGGER })
  expect(await (await send(routineId, row('DE', false), 'skip')).json()).toEqual({ ok: true, duplicate: true })
  expect(listJobs(db())).toHaveLength(6)
  expect(triggerShapeErrors(a)).toEqual([])
  for (const bad of [hook('a..b','x'), hook('a','  '), hook('a','x'.repeat(257))])
    expect(triggerShapeErrors(bad)).not.toHaveLength(0)
})

it.each(['open', 'closed'])('does not acknowledge a silently skipped webhook receipt (%s)', async status => {
  const { claimDueJobs, requeueAllLeased } = await import('../../main/store/jobs')
  updateRoutine(routineId, { trigger: { ...TRIGGER, onlyWhen: { field: 'status', equals: 'open' } } })
  const send = () => post(`/hooks/${routineId}`, { status }, {
    authorization: 'Bearer ' + TRIGGER.token, 'Idempotency-Key': 'retry-after-restart'
  })
  db().exec('CREATE TEMP TRIGGER skip_receipt BEFORE INSERT ON webhook_receipts BEGIN SELECT RAISE(IGNORE); END')
  try {
    expect((await send()).status).toBe(503)
    expect(listJobs(db())).toHaveLength(0)
  } finally { db().exec('DROP TRIGGER skip_receipt') }
  expect(await (await send()).json()).toEqual({ ok: true })
  const expected = status === 'open' ? 1 : 0
  expect(claimDueJobs(db(), Date.now(), 120000)).toHaveLength(expected)
  expect(requeueAllLeased(db())).toBe(expected)
  if (!expected) updateRoutine(routineId, { trigger: TRIGGER })
  expect(await (await send()).json()).toEqual({ ok: true, duplicate: true })
  expect(listJobs(db())).toHaveLength(expected)
})

describe('local GitHub CI filter', () => {
  const onlyWhen = { field: 'github:ci', equals: 'Docs/Guide#42:success' }
  const pull_requests = [{ number: 42 }, { number: 42 }]
  const run = { status: 'completed', conclusion: 'success', check_suite: { pull_requests } }
  const payload = { action: 'completed', repository: { full_name: 'docs/guide' }, check_run: run }
  const deliver = (body: unknown, key: string) => post(`/hooks/${routineId}`, body, {
    authorization: `Bearer ${TRIGGER.token}`, 'Idempotency-Key': key
  })

  it('accepts a precise target only', async () => {
    const { triggerShapeErrors } = await import('../../shared/triggers')
    expect(triggerShapeErrors({ ...TRIGGER, onlyWhen })).toEqual([])
    for (const equals of ['Docs/Guide#0:success', 'Docs/Guide#42:', 'Docs#42:success',
      'Docs/Guide#42:pending', 'Docs/Guide#9007199254740992:success']) {
      expect(triggerShapeErrors({ ...TRIGGER, onlyWhen: { ...onlyWhen, equals } })).not.toEqual([])
    }
  })

  it('dispatches once and discards a pending run after the target PR changes', async () => {
    const { makeJobRunner } = await import('../run-job')
    const { JobWorker } = await import('../worker')
    let calls = 0
    const worker = new JobWorker(db(), { now: Date.now, runJob: makeJobRunner(db(), async () => { calls++ }) }, () => {})
    updateRoutine(routineId, { trigger: { ...TRIGGER, onlyWhen } })
    await Promise.all([deliver(payload, 'first'), deliver(payload, 'first')])
    worker.tick()
    await worker.drain()
    expect(calls).toBe(1)
    expect((await deliver(payload, 'pending')).status).toBe(200)
    expect(listJobs(db())).toHaveLength(2)
    updateRoutine(routineId, { trigger: { ...TRIGGER, onlyWhen: { ...onlyWhen, equals: 'Docs/Guide#43:success' } } })
    worker.tick()
    await worker.drain()
    expect(listJobs(db()).every(j => j.status === 'done')).toBe(true)
    expect(calls).toBe(1)
  })

  it('checks one completed event and preserves receipts through edits', async () => {
    updateRoutine(routineId, { trigger: { ...TRIGGER, onlyWhen } })
    const other = { ...payload, repository: { full_name: 'other/guide' } }
    const excluded = [other, { ...payload, action: 'requested' }, { ...payload, check_suite: run },
      { ...payload, check_run: { ...run, status: 'queued' } },
      { ...payload, check_run: { ...run, conclusion: 'failure' } },
      { ...payload, check_run: { ...run, check_suite: { pull_requests: [{ number: '42' }] } } },
      { 'github:ci': onlyWhen.equals }]
    for (const [i, body] of excluded.entries()) expect((await deliver(body, 'skip-' + i)).status).toBe(200)
    expect(listJobs(db())).toHaveLength(0)
    await Promise.all([deliver(payload, 'run'), deliver(payload, 'run')])
    expect(listJobs(db())).toHaveLength(1)
    expect((await deliver(other, 'run')).status).toBe(409)
    for (const key of ['check_suite', 'workflow_run']) {
      const { action, repository } = payload
      expect((await deliver({ action, repository, [key]: { ...run, pull_requests } }, key)).status).toBe(200)
    }
    expect(listJobs(db())).toHaveLength(3)
    updateRoutine(routineId, { trigger: TRIGGER })
    expect(await (await deliver(other, 'skip-0')).json()).toEqual({ ok: true, duplicate: true })
    expect(listJobs(db())).toHaveLength(3)
  })
})

describe('local GitHub push filter', () => {
  const filter = (equals: string) => ({ ...TRIGGER, onlyWhen: { field: 'github:push', equals } })
  const trigger = filter('Docs/Guide:Feature/Intro')
  const payload = {
    repository: { full_name: 'docs/guide' }, ref: 'refs/heads/Feature/Intro',
    deleted: false, after: 'a'.repeat(40)
  }
  const deliver = (body: unknown, key: string) => post(`/hooks/${routineId}`, body, {
    authorization: `Bearer ${TRIGGER.token}`, 'Idempotency-Key': key
  })

  it('distinguishes exact branches even in the pending job identity', async () => {
    const { triggerShapeErrors } = await import('../../shared/triggers')
    const { routineSourceKey } = await import('../../main/store/delivery')
    expect(triggerShapeErrors(trigger)).toEqual([])
    for (const suffix of ['', '/main', 'a//b', 'main*', 'a/.b', 'a.lock/b', 'a..b', 'a b', 'a:b', '-main']) {
      expect(triggerShapeErrors(filter('docs/guide:' + suffix))).not.toEqual([])
    }
    const key = (equals: string) => routineSourceKey({ trigger: filter(equals) })
    expect(key('Docs/Guide:Main')).toBe(key('docs/guide:Main'))
    expect(key('Docs/Guide:Main')).not.toBe(key('docs/guide:main'))
  })

  it('keeps duplicates and excluded events acknowledged through a case-only edit', async () => {
    const { makeJobRunner } = await import('../run-job')
    const { JobWorker } = await import('../worker')
    updateRoutine(routineId, { trigger })
    const lower = { ...payload, ref: 'refs/heads/feature/intro' }
    const excluded = [lower, { ...payload, ref: 'refs/tags/Feature/Intro' }, { ...payload, deleted: true },
      { ...payload, repository: { full_name: 'other/guide' } }, { ...payload, after: '0'.repeat(40) },
      { ...payload, deleted: undefined }, { ...payload, after: undefined }, { 'github:push': trigger.onlyWhen.equals }]
    for (const [i, body] of excluded.entries()) expect((await deliver(body, 'skip-' + i)).status).toBe(200)
    expect(listJobs(db())).toHaveLength(0)
    await Promise.all([deliver(payload, 'first'), deliver(payload, 'first')])
    expect(listJobs(db())).toHaveLength(1)
    updateRoutine(routineId, { trigger: filter('docs/guide:feature/intro') })
    let calls = 0
    const worker = new JobWorker(db(), { now: Date.now, runJob: makeJobRunner(db(), async () => { calls++ }) }, () => {})
    worker.tick()
    await worker.drain()
    expect(calls).toBe(0)
    expect(await (await deliver(lower, 'skip-0')).json()).toEqual({ ok: true, duplicate: true })
    expect((await deliver(lower, 'first')).status).toBe(409)
    await Promise.all([deliver(lower, 'next'), deliver(lower, 'next')])
    worker.tick()
    await worker.drain()
    expect(calls).toBe(1)
    expect(listJobs(db())).toHaveLength(2)
  })
})

describe('local pull request lifecycle', () => {
  const filter = (event: string) => ({ ...TRIGGER, onlyWhen: { field: 'github:pr', equals: 'Docs/Guide#42:' + event } })
  const deliver = (body: unknown, key: string) => post(`/hooks/${routineId}`, body, {
    authorization: `Bearer ${TRIGGER.token}`, 'Idempotency-Key': key
  })
  const events = ['opened', 'closed', 'merged']
  const payload = (event: string) => ({
    repository: { full_name: 'docs/guide' }, number: 42, action: event === 'opened' ? 'opened' : 'closed',
    pull_request: { number: 42, state: event === 'opened' ? 'open' : 'closed', merged: event === 'merged',
      title: 'Private title', body: 'Private body' }
  })

  it.each(events)('delivers only %s with minimal data, even on concurrent retries', async event => {
    const { triggerShapeErrors } = await import('../../shared/triggers')
    expect(triggerShapeErrors(filter(event))).toEqual([])
    expect(triggerShapeErrors(filter('reopened'))).not.toEqual([])
    updateRoutine(routineId, { trigger: filter(event) })
    for (const other of events.filter(e => e !== event)) {
      expect((await deliver(payload(other), other)).status).toBe(200)
    }
    expect(listJobs(db())).toHaveLength(0)
    await Promise.all([deliver(payload(event), event), deliver(payload(event), event)])
    const jobs = listJobs(db())
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.payload.event).toMatchObject({ data: { repository: 'docs/guide', pull: 42, event } })
    expect(JSON.stringify(jobs)).not.toContain('Private')
    expect((await deliver({ ...payload(event), extra: true }, event)).status).toBe(409)
  })

  it('rejects mixed identities and ambiguous closure, retaining excluded receipts after an edit', async () => {
    updateRoutine(routineId, { trigger: filter('merged') })
    const body = payload('merged')
    const invalid = [payload('closed'), { ...body, number: 43 }, { ...body, repository: { full_name: 'other/guide' } },
      { ...body, action: 'merged' }, { ...body, review: {} }, { ...body, issue: {} },
      ...[{ number: 43 }, { number: '42' }, { merged: 'true' }, { merged: undefined }, { state: 'open' }]
        .map(delta => ({ ...body, pull_request: { ...body.pull_request, ...delta } }))]
    for (const [i, row] of invalid.entries()) expect((await deliver(row, 'bad-' + i)).status).toBe(200)
    updateRoutine(routineId, { trigger: filter('closed') })
    expect(await (await deliver(payload('closed'), 'bad-0')).json()).toEqual({ ok: true, duplicate: true })
    expect(listJobs(db())).toHaveLength(0)
  })
})

describe('signed GitHub via an authenticated local relay', () => {
  it('accepts a signed submitted review once, strips private text and retains excluded receipts across edits', async () => {
    const { createHmac } = await import('node:crypto')
    const { setMasterKeyStorage, protectGithubSecret, safeStorageBackendForEnv } = await import('../master-keys')
    const fake = safeStorageBackendForEnv(null, { SANDBOT_TEST_FAKE_SAFESTORAGE: join(dataDir(), 'review-fake') })!
    setMasterKeyStorage(Object.assign(fake, { getSelectedStorageBackend: () => 'gnome_libsecret' }))
    try {
      const secret = 'synthetic-review-'.repeat(3)
      const githubSeal = await protectGithubSecret(secret)
      const filter = (state: string) => ({ ...TRIGGER, githubSigned: true as const, githubSeal,
        onlyWhen: { field: 'github:review', equals: 'docs/guide#42:' + state } })
      updateRoutine(routineId, { trigger: filter('approved') })
      const path = '/hooks/' + routineId
      const authorization = 'Bearer ' + TRIGGER.token
      const headers = (body: string) => ({
        authorization, 'x-hub-signature-256': 'sha256=' + createHmac('sha256', secret).update(body).digest('hex')
      })
      const payload = {
        action: 'submitted', repository: { full_name: 'docs/guide' },
        pull_request: { number: 42, title: 'PRIVATE-TITLE', body: 'PRIVATE-PR' },
        review: { id: 501, state: 'approved', body: 'PRIVATE-REVIEW', user: { login: 'PRIVATE-LOGIN' } }
      }
      const raw = JSON.stringify(payload)
      expect((await post(path, raw, { authorization })).status).toBe(401)
      expect((await post(path, raw, { ...headers(raw), authorization: '' })).status).toBe(401)
      expect((await post(path, raw + ' ', headers(raw))).status).toBe(401)
      const skipped = JSON.stringify({ ...payload, review: { ...payload.review, id: 502, state: 'changes_requested' } })
      for (const body of [skipped, JSON.stringify({ ...payload, action: 'edited' }),
        JSON.stringify({ ...payload, review: { ...payload.review, id: 0 } }),
        JSON.stringify({ ...payload, pull_request: { number: 43 } }),
        JSON.stringify({ ...payload, repository: { full_name: 'other/guide' } })]) {
        expect((await post(path, body, headers(body))).status).toBe(200)
      }
      expect(listJobs(db())).toHaveLength(0)
      const responses = await Promise.all([1, 2].map(n => post(path, raw, {
        ...headers(raw), 'X-GitHub-Delivery': 'review-' + n, 'Idempotency-Key': 'review-' + n
      })))
      expect(responses.map(r => r.status)).toEqual([200, 200])
      const results = await Promise.all(responses.map(r => r.json()))
      expect(results.filter(r => r.duplicate)).toHaveLength(1)
      const jobs = listJobs(db())
      expect(jobs).toHaveLength(1)
      expect(jobs[0]!.payload.event).toMatchObject({ data: { repository: 'docs/guide', pull: 42 } })
      expect(JSON.stringify(jobs)).not.toContain('PRIVATE-')
      updateRoutine(routineId, { trigger: filter('changes_requested') })
      expect(await (await post(path, skipped, headers(skipped))).json()).toEqual({ ok: true, duplicate: true })
      expect(listJobs(db())).toHaveLength(1)
    } finally {
      setMasterKeyStorage(null)
    }
  })

  it('requires both checks and deduplicates the signed bytes even through edits', async () => {
    const { createHmac } = await import('node:crypto')
    const { setMasterKeyStorage, protectGithubSecret, safeStorageBackendForEnv } = await import('../master-keys')
    const fake = safeStorageBackendForEnv(null, { SANDBOT_TEST_FAKE_SAFESTORAGE: join(dataDir(), 'fake') })!
    setMasterKeyStorage(Object.assign(fake, { getSelectedStorageBackend: () => 'gnome_libsecret' }))
    const secret = 'synthetic-only-'.repeat(3)
    const raw = JSON.stringify({ deleted: false, ref: 'refs/heads/main', repository: { full_name: 'docs/guide' },
      commits: [{ message: 'PRIVATE-COMMIT-MARKER' }], after: 'a'.repeat(40) })
    const path = '/hooks/' + routineId
    const authorization = 'Bearer ' + TRIGGER.token
    const headers = (body: string) => ({
      authorization, 'x-hub-signature-256': 'sha256=' + createHmac('sha256', secret).update(body).digest('hex')
    })
    try {
      const githubSeal = await protectGithubSecret(secret)
      const signed = (branch: string) => ({ ...TRIGGER, githubSigned: true as const, githubSeal,
        onlyWhen: { field: 'github:push', equals: 'docs/guide:' + branch } })
      updateRoutine(routineId, { trigger: signed('main') })
      expect((await post(path, raw + ' ', headers(raw))).status).toBe(401)
      expect((await post(path, raw, { authorization })).status).toBe(401)
      expect((await post(path, raw, { ...headers(raw), authorization: '' })).status).toBe(401)
      expect(listJobs(db())).toHaveLength(0)
      const responses = await Promise.all([1, 2].map(n => post(path, raw, {
        ...headers(raw), 'X-GitHub-Delivery': 'delivery-' + n, 'Idempotency-Key': 'idem-' + n
      })))
      expect(responses.map(r => r.status)).toEqual([200, 200])
      const results = await Promise.all(responses.map(r => r.json()))
      expect(results.filter(r => r.duplicate)).toHaveLength(1)
      expect(listJobs(db())).toHaveLength(1)
      expect(JSON.stringify(listJobs(db()))).not.toContain('PRIVATE-COMMIT-MARKER')
      const next = raw.replace('heads/main', 'heads/next')
      expect((await post(path, next, headers(next))).status).toBe(200)
      updateRoutine(routineId, { trigger: signed('next') })
      expect(await (await post(path, next, headers(next))).json()).toEqual({ ok: true, duplicate: true })
      expect(listJobs(db())).toHaveLength(1)
      setMasterKeyStorage(null)
      expect((await post(path, raw, headers(raw))).status).toBe(503)
      updateRoutine(routineId, { enabled: 0 })
      expect((await post(path, raw, { authorization })).status).not.toBe(200)
    } finally {
      setMasterKeyStorage(null)
    }
  })
})
