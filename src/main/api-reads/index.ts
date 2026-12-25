import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { ActiveRead, ReadEdit, ReadResult } from '../../shared/api-reads'
import type { ToolDef } from '../agent/llm'
import { actionBlocked } from '../agent/permissions'
import { getAgent } from '../store/db'
import { currentMission } from '../store/mission-context'
import { UI } from '../../shared/ui-messages'
import { ui } from '../ui-language'
import { preview } from './spec'
import { fetchRead } from './request'

// Only the selected operation survives the preview, for this daemon session.
// Re-adding an operation always allocates a different approval target.
const active = new Map<string, ActiveRead>()
const ongoing = new Map<string, AbortController>()
// Keep single-use authorization out of the list, tool schema, transcript and disk.
const temporary = new Map<string, { token: string; timer: NodeJS.Timeout }>()
function revoke(id: string) {
  const credential = temporary.get(id)
  if (credential) clearTimeout(credential.timer)
  temporary.delete(id)
  active.delete(id)
  ongoing.get(id)?.abort()
}
function eligible(id: string): boolean {
  const agent = typeof id === 'string' && getAgent(id)
  return !!agent && !agent.parentId && agent.deletedAt == null && agent.archivedAt == null
}
export function editReads(edit: ReadEdit): ReadResult {
  const list = () => Array.from(active.values(), op => ({...op}))
  try {
    if (edit.kind === 'list') return {active:list()}
    if (edit.kind === 'remove') {
      if (!active.has(edit.id)) throw Error('missing')
      revoke(edit.id)
    } else {
      const ops = preview(edit.json, edit.endpoint)
      if (edit.kind === 'preview') return {active:list(), preview:ops}
      if (edit.kind !== 'add' || !eligible(edit.owner) || active.size >= 32) throw Error('owner')
      const op = ops.find(x => isDeepStrictEqual(x, edit.operation))
      const own = list().filter(x => x.owner === edit.owner)
      if (!op || own.length >= 5 || own.some(x => x.url === op.url && x.query === op.query)) throw Error('selection')
      const id = randomUUID()
      if (op.requiresBearer || edit.bearer !== undefined) {
        const token = edit.bearer
        if (typeof token !== 'string' || token.length < 16 || token.length > 4096 ||
            !/^[A-Za-z0-9._~+/-]+=*$/.test(token) || JSON.stringify(op).includes(token)) throw Error('authorization')
        const lifetime = 10 * 60_000
        temporary.set(id, { token, timer: setTimeout(() => revoke(id), lifetime).unref() })
        active.set(id, { ...op, id, owner:edit.owner, expiresAt: Date.now() + lifetime })
      } else active.set(id, { ...op, id, owner:edit.owner })
    }
    return {active:list()}
  } catch { return {active:list(), failed:true} }
}

type Args = Record<string, unknown>
const allowed = (op: ActiveRead) => (op.expiresAt === undefined || (Date.now() < op.expiresAt && temporary.has(op.id))) &&
  !actionBlocked('read_api',{id:op.id}) &&
  !actionBlocked('web_fetch',{url:op.url}) && !currentMission() && eligible(op.owner)
export function readTool(owner: string): ToolDef | undefined {
  const ops = [...active.values()].filter(x => x.owner === owner && allowed(x))
  if (!ops.length) return
  return {
    name: 'read_api',
    description: 'Read one fixed JSON endpoint with user approval. Identifiers are data only. ' +
      ops.map(x => x.id + ' ' + x.method + ' ' + x.url + (x.query ? ' '+x.query : '')).join(' | '),
    parameters:{type:'object',properties:{id:{type:'string',enum:ops.map(o=>o.id)}},required:['id'],additionalProperties:false}
  }
}

export function proposeRead(owner: string, input: Args) {
  const op = typeof input.id === 'string' && active.get(input.id)
  if (!op || op.owner !== owner || Object.keys(input).length !== 1 || !allowed(op)) return null
  const message = ui(op.expiresAt ? UI.readAuthorizedApi : UI.readPublicApi, { destination: op.method + ' ' + op.url, body: op.query ? JSON.stringify({query:op.query}) : '—' })
  let used = false
  const commit = async (agent: string, args: Args, signal: AbortSignal, guard: () => void) => {
    if (used || ongoing.has(op.id)) throw Error('single use')
    used = true
    const cancel = new AbortController()
    const stop = AbortSignal.any([signal,cancel.signal,AbortSignal.timeout(15000)])
    function check(): void {
      stop.throwIfAborted()
      guard()
      if (!op || owner !== agent || active.get(op.id) !== op || args.id !== op.id ||
          Object.keys(args).length !== 1 || !allowed(op)) throw Error('expired')
    }
    check()
    ongoing.set(op.id, cancel)
    try {
      const result = await fetchRead(op, stop, check, temporary.get(op.id)?.token)
      check()
      return result
    } finally {
      ongoing.delete(op.id)
      if (op.expiresAt) revoke(op.id)
    }
  }
  return { message, commit }
}
export type ReadCommit = NonNullable<ReturnType<typeof proposeRead>>['commit']
