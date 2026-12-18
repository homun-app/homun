import { randomBytes } from 'node:crypto'
import { isHelloAuthorized, parseMessage } from './rpc'

export type Right = 'history' | 'submit' | 'decide' | 'watch'
type Command =
  | { kind: 'history' }
  | { kind: 'submit', nonce: string, text: string }
  | { kind: 'decide', ticket: string, allow: boolean }
  | { kind: 'watch' }

function denied(): never { throw Error('DENIED') }

// Deliberately no generic RPC forwarding or user-supplied profile path.
function decode(raw: string, agent: string): Command {
  const request = parseMessage(raw)
  if (!request || !('method' in request)) return denied()
  const args = request.params ?? []
  if (args[0] !== agent) return denied()
  const [, key, value] = args
  switch (request.method) {
    case 'history':
    case 'watch':
      if (args.length === 1) return { kind: request.method }
      break
    case 'submit':
      if (args.length === 3 && typeof key === 'string' && /^[a-z0-9-]{1,64}$/.test(key)
        && typeof value === 'string' && value.length && value.length <= 2048)
        return { kind: 'submit', nonce: key, text: value }
      break
    case 'decide':
      if (args.length === 3 && typeof key === 'string' && typeof value === 'boolean')
        return { kind: 'decide', ticket: key, allow: value }
  }
  return denied()
}

// Instantiate once per trusted profile process. The transport owns the returned
// session object. Neither policy updates nor event publication are client RPCs.
export function profileSession(agent: string, credential: string,
  initial: readonly Right[], dispatch: (command: Command, current: () => boolean) => Promise<unknown>) {
  if (!agent || !credential) return denied()
  let rights = new Set(initial)
  let generation = 0
  let active: object | undefined
  let notify: (() => void) | undefined
  function disconnect() { active = notify = undefined }
  return {
    replacePolicy(next: readonly Right[]) {
      generation++
      rights = new Set(next)
      notify = undefined
      if (!rights.size) {
        credential = ''
        disconnect()
      }
    },
    rotate() {
      disconnect()
      credential = randomBytes(32).toString('hex')
      return credential
    },
    changed() {
      // Only a hint. Reading content always requires a fresh scoped request.
      if (active && rights.has('watch') && rights.has('history')) notify?.()
    },
    open(hello: string, hint: () => void) {
      if (!credential || !rights.size || !isHelloAuthorized(parseMessage(hello), credential)) return denied()
      disconnect()
      const connection = active = {}
      return {
        close() { if (active === connection) disconnect() },
        async request(raw: string, deliver?: (value: unknown) => void) {
          const command = decode(raw, agent)
          const version = generation
          const current = () => active === connection && generation === version &&
            rights.has(command.kind) && (command.kind !== 'watch' || rights.has('history'))
          if (!current()) return denied()
          if (command.kind === 'watch') { notify = hint; deliver?.(true); return true }
          const result = await dispatch(command, current)
          if (!current()) return denied()
          deliver?.(result); return result
        }
      }
    }
  }
}
