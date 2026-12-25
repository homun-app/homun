// Webhook dei trigger (fase 6, §3bis L3): POST http://127.0.0.1:<porta del
// daemon>/hooks/<routineId> con Authorization: Bearer <token della routine>.
// Corpo massimo 64 KB; token sbagliato → 401, routine assente/disattiva →
// 404, corpo troppo grande → 413. La richiesta valida accoda un job
// 'routine-run' con l'evento nel payload (entra nel turno nel blocco
// <evento>, come dato e non come istruzione). Il corpo non scade mai nella
// coda: un webhook ricevuto a agente occupato viene eseguito appena libero.
import { githubSecret } from './master-keys'
import { createHash, createHmac, timingSafeEqual, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { GITHUB_REVIEW_FIELD, gitReviewEvent } from '../shared/github-review'
import { GITHUB_PR_FIELD, gitPrEvent } from '../shared/github-pr'
import { GITHUB_PUSH_FIELD, gitPushTarget, matchesGitPush } from '../shared/github-push'
import { GITHUB_CI_FIELD, gitCiTarget, matchesGitCi } from '../shared/github-ci'
import { acceptsItem } from './field-watch'
import { acceptWebhook, routineSourceKey } from '../main/store/delivery'
import { getRoutine } from '../main/store/db'
import { enqueueJob } from '../main/store/jobs'
import { triggerEventTitle } from '../shared/triggers'
import type { SandbotEvent, TriggerEventPayload } from '../shared/types'

/** Tetto del corpo della richiesta (spec: 64 KB). */
export const WEBHOOK_MAX_BODY = 64 * 1024

/** Genera il token di una routine webhook (il server lo crea, la UI lo copia). */
export function generateWebhookToken(): string {
  return randomBytes(24).toString('base64url')
}

export interface WebhookDeps {
  db: DatabaseSync
  emit(e: SandbotEvent): void
  now(): number
}

/** Confronto timing-safe del token (Bearer). */
export function webhookTokenOk(header: string | undefined, expected: string): boolean {
  const m = /^Bearer\s+(.+)$/.exec(header ?? '')
  if (!m) return false
  const a = Buffer.from(m[1]!)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Legge il corpo rispettando il tetto: oltre `max` scarta il resto e torna
 * null (→ 413) SENZA chiudere la socket, così il cliente riceve davvero la
 * risposta; un corpo oltre 10× il tetto spegne la connessione (protezione).
 */
function readBody(req: IncomingMessage, max: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    let overflow = false
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > max) {
        overflow = true
        chunks.length = 0
        if (size > max * 10) {
          req.destroy()
          resolve(null)
        }
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(overflow ? null : Buffer.concat(chunks)))
    req.on('error', () => resolve(null))
  })
}

const send = (res: ServerResponse, code: number, body: Record<string, unknown>): void => {
  res.writeHead(code, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

/** La richiesta è per un hook? (POST /hooks/<routineId>) */
export function isWebhookRequest(req: IncomingMessage): boolean {
  return req.method === 'POST' && !!/^\/hooks\/\d+/.exec(req.url ?? '')
}

/**
 * Gestisce la richiesta di webhook; true se era un /hooks/* (ha risposto).
 * Il token vive nel trigger della routine (creato insieme, mostrato dalla UI
 * per essere copiato): non c'è auth del canale ws qui perché il chiamante è
 * un sistema esterno, non la UI.
 */
export async function handleWebhook(req: IncomingMessage, res: ServerResponse, deps: WebhookDeps): Promise<boolean> {
  if (!isWebhookRequest(req)) return false
  const id = Number(/^\/hooks\/(\d+)/.exec(req.url ?? '')?.[1])
  const routine = Number.isInteger(id) && id > 0 ? getRoutine(id) : null
  const trigger = routine?.trigger
  if (!routine || trigger?.type !== 'webhook') {
    // fase 18a (E0): risposte HTTP a un chiamante esterno — inglese
    send(res, 404, { ok: false, error: 'webhook routine not found' })
    return true
  }
  if (!webhookTokenOk(req.headers.authorization, trigger.token)) {
    send(res, 401, { ok: false, error: 'invalid token' })
    return true
  }
  if (!routine.enabled) {
    send(res, 404, { ok: false, error: 'routine is paused' })
    return true
  }
  const body = await readBody(req, WEBHOOK_MAX_BODY)
  if (body === null) {
    send(res, 413, { ok: false, error: `body over ${WEBHOOK_MAX_BODY} bytes` })
    return true
  }
  if (trigger.onlyWhen?.field === GITHUB_REVIEW_FIELD && !trigger.githubSigned) {
    send(res, 401, { ok: false, error: 'signature required' })
    return true
  }
  if (trigger.githubSigned) {
    const signatures = req.headersDistinct['x-hub-signature-256']
    const signature = signatures?.[0]
    if (!trigger.githubSeal || signatures?.length !== 1 || !signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) {
      send(res, 401, { ok: false, error: 'signature required' })
      return true
    }
    try {
      const expected = createHmac('sha256', await githubSecret(trigger.githubSeal)).update(body).digest()
      if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) {
        send(res, 401, { ok: false, error: 'invalid signature' })
        return true
      }
    } catch {
      send(res, 503, { ok: false, error: 'verification unavailable' })
      return true
    }
  }
  // The token or the enabled state may have changed during the upload.
  const current = getRoutine(id)
  if (!current?.enabled || current.trigger?.type !== 'webhook' || current.trigger.token !== trigger.token ||
      ((trigger.githubSigned || current.trigger.githubSigned) && routineSourceKey(current) !== routineSourceKey(routine))) {
    send(res, 404, { ok: false, error: 'routine is paused' })
    return true
  }
  const keys = req.headersDistinct['idempotency-key']
  // Only the raw body is covered by the signature. Delivery headers can change on retry.
  const key = trigger.githubSigned ? 'signed-github:' + createHash('sha256').update(body).digest('hex') : keys?.[0]
  if (!trigger.githubSigned && keys && (keys.length !== 1 || !key || key.length > 256)) {
    send(res, 400, { ok: false, error: 'expected one Idempotency-Key of 1–256 bytes' })
    return true
  }
  const text = body.toString('utf8')
  if (trigger.githubSigned && !Buffer.from(text).equals(body)) {
    send(res, 400, { ok: false, error: 'invalid UTF-8' })
    return true
  }
  let data: unknown = text
  try {
    data = JSON.parse(text)
  } catch {
    // corpo non JSON: entra come testo grezzo
  }
  const now = deps.now()
  // fase 17c correzioni (D1): kind per la bolla UI, titolo inglese per il modello
  const event: TriggerEventPayload = {
    source: 'webhook',
    kind: 'webhook',
    title: triggerEventTitle('webhook'),
    data,
    at: now
  }
  // Keep the receipt even for a non-match. A retry after an edit must
  // not turn a previously acknowledged delivery into a new job.
  const filter = current.trigger.onlyWhen
  let matches: boolean
  if (filter?.field === GITHUB_REVIEW_FIELD) {
    const review = trigger.githubSigned && current.trigger.githubSigned ? gitReviewEvent(data, filter.equals) : undefined
    matches = !!review
    if (review) event.data = review
  } else if (filter?.field === GITHUB_PR_FIELD) {
    const pr = gitPrEvent(data, filter.equals)
    matches = !!pr
    if (pr) event.data = pr
  } else if (filter?.field === GITHUB_PUSH_FIELD) {
    matches = matchesGitPush(data, filter.equals)
    if (matches && trigger.githubSigned) event.data = { event: 'push', ...gitPushTarget(filter.equals), after: (data as { after: string }).after }
  } else if (filter?.field === GITHUB_CI_FIELD) {
    matches = matchesGitCi(data, filter.equals)
    if (matches && trigger.githubSigned) event.data = { event: 'ci', ...gitCiTarget(filter.equals) }
  } else {
    matches = !trigger.githubSigned && acceptsItem(data, filter)
  }
  let result: ReturnType<typeof acceptWebhook>
  try {
    result = acceptWebhook(deps.db, id, key, body, now, () => !matches ? 'filtered' : enqueueJob(deps.db, {
      agentId: current.agent_id,
      kind: 'routine-run',
      payload: { routineId: current.id, title: current.title, prompt: current.prompt, event, routineSource: routineSourceKey(current) },
      runAt: now,
      now
    }))
  } catch {
    send(res, 503, { ok: false, error: 'could not persist webhook' })
    return true
  }
  if (result === 'conflict') send(res, 409, { ok: false, error: 'Idempotency-Key reused with different body' })
  else if (result === 'unavailable') send(res, 404, { ok: false, error: 'agent unavailable' })
  else send(res, 200, result === 'duplicate' ? { ok: true, duplicate: true } : { ok: true })
  return true
}
