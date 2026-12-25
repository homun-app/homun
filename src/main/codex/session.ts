import type { QuickReply, QuickStatus } from '../../shared/codex-quick'
import { validDevice } from './device'

type Json = Record<string, unknown>
export interface Transport {
  send(packet: Json): void
  close(): void
}
export type Start = (receive: (packet: Json) => void, failed: () => void) => Transport | Promise<Transport>

function record(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('protocol')
  return value as Json
}

export const isolated = {
  ephemeral: true, isolatedDynamicTools: true, dynamicTools: [], environments: [],
  approvalPolicy: 'never', sandbox: 'read-only', modelProvider: 'openai',
  allowProviderModelFallback: false,
  baseInstructions: 'Answer the user directly in their language. You have no tools or access to their files.',
  developerInstructions: 'Return a self-contained plain text answer. Never claim to have performed actions.'
}

export function checkedThread(value: unknown): string {
  const r = record(value)
  const thread = record(r.thread)
  const box = record(r.sandbox)
  if (r.isolatedDynamicTools !== true || thread.ephemeral !== true ||
      r.modelProvider !== 'openai' || r.approvalPolicy !== 'never' ||
      box.type !== 'readOnly' || box.networkAccess !== false ||
      !Array.isArray(r.instructionSources) || r.instructionSources.length ||
      !Array.isArray(r.runtimeWorkspaceRoots) || r.runtimeWorkspaceRoots.length ||
      typeof thread.id !== 'string' || !thread.id) throw Error('isolation')
  return thread.id
}

// Exactly one login and one pending RPC. Never put request text or server errors in logs.
export class QuickSession {
  private state: QuickReply = { status: 'idle' }
  private wire?: Transport
  private timer?: ReturnType<typeof setTimeout>
  private seq = 0
  private generation = 0
  private pending?: { id: number; resolve: (value: Json) => void; reject: () => void }
  private login?: string
  private question?: { thread: string; turn?: string; text?: string; resolve: (reply: QuickReply) => void }
  constructor(private readonly start: Start) {}

  status(): QuickReply { return { ...this.state } }
  stop(status: QuickStatus = 'idle'): QuickReply {
    ++this.generation
    clearTimeout(this.timer)
    const wire = this.wire
    this.wire = undefined
    this.state = { status }
    this.login = undefined
    this.pending?.reject()
    this.pending = undefined
    this.question?.resolve(this.status())
    this.question = undefined
    wire?.close()
    return this.status()
  }
  private timeout(ms: number): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.stop('failed'), ms)
  }
  private rpc(method: string, params: Json): Promise<Json> {
    return new Promise((resolve, reject) => {
      if (!this.wire || this.pending) return reject()
      const id = ++this.seq
      this.pending = { id, resolve, reject }
      this.wire.send({ id, method, params })
    })
  }
  private async account(): Promise<void> {
    const r = await this.rpc('account/read', { refreshToken: false })
    if (record(r.account).type !== 'chatgpt') throw Error('account')
  }
  async connect(): Promise<QuickReply> {
    if (!['idle','failed'].includes(this.state.status)) return this.status()
    const gen = ++this.generation
    this.state = { status: 'connecting' }
    this.timeout(30000)
    try {
      const wire = await this.start(packet => {
        if (gen !== this.generation) return
        try { this.receive(packet) } catch { this.stop('failed') }
      }, () => { if (gen === this.generation) this.stop('failed') })
      if (gen !== this.generation) {
        wire.close()
        return this.status()
      }
      this.wire = wire
      await this.rpc('initialize', { clientInfo: { name: 'homun', version: '0.3.1003' }, capabilities: { experimentalApi: true } })
      this.wire.send({ method: 'initialized' })
      if ((await this.rpc('account/read', { refreshToken: false })).account !== null) throw Error('session')
      // Require a compatible host before asking for a login.
      checkedThread(await this.rpc('thread/start', isolated))
      const r = await this.rpc('account/login/start', { type: 'chatgptDeviceCode' })
      const device = validDevice(r)
      if (!device || r.type !== 'chatgptDeviceCode' || typeof r.loginId !== 'string' || !r.loginId) throw Error('device')
      this.login = r.loginId
      this.state = { status: 'waiting', code: device.code }
      this.timeout(15 * 60_000)
    } catch { if (gen === this.generation) this.stop('failed') }
    return this.status()
  }
  private receive(m: Json): void {
    if (m.id !== undefined) {
      // A server-initiated request (including approval or tool execution) is forbidden.
      if (m.method || !this.pending || this.pending.id !== m.id || m.error) throw Error('rpc')
      const result = record(m.result)
      this.pending.resolve(result)
      this.pending = undefined
      return
    }
    if (m.method === 'account/login/completed') {
      const p = record(m.params)
      if (!this.login || p.loginId !== this.login || p.success !== true) throw Error('login')
      this.login = undefined
      this.state = { status: 'connecting' }
      const gen = this.generation
      this.timeout(15000)
      void this.account().then(() => {
        if (gen === this.generation) {
          this.state = { status: 'ready' }
          clearTimeout(this.timer)
        }
      }, () => { if (gen === this.generation) this.stop('failed') })
    }
    const q = this.question
    if (!q || !['item/started','item/completed','turn/completed','error'].includes(String(m.method))) return
    const p = record(m.params)
    if (p.threadId !== q.thread || m.method === 'error') throw Error('turn')
    if (m.method === 'item/started' || m.method === 'item/completed') {
      const item = record(p.item)
      if (!q.turn || p.turnId !== q.turn) throw Error('turn')
      if (!['userMessage','agentMessage','reasoning','plan'].includes(String(item.type))) throw Error('unexpected action')
      if (m.method === 'item/started') return
      if (item.type === 'agentMessage' && (item.phase === 'final_answer' || item.phase == null) &&
          typeof item.text === 'string') q.text = item.text
      return
    }
    const turn = record(p.turn)
    if (!q.turn || turn.id !== q.turn || turn.status !== 'completed' || !q.text?.trim()) throw Error('incomplete')
    clearTimeout(this.timer)
    this.question = undefined
    this.state = { status: 'ready' }
    q.resolve({ status: 'ready', answer: q.text })
  }
  async ask(text: string): Promise<QuickReply> {
    if (this.state.status !== 'ready' || typeof text !== 'string' || !text.trim() || text.length > 8000) return { status: 'failed' }
    const gen = this.generation
    this.state = { status: 'busy' }
    this.timeout(120000)
    try {
      await this.account()
      const thread = checkedThread(await this.rpc('thread/start', isolated))
      const answer = new Promise<QuickReply>(resolve => { this.question = { thread, resolve } })
      const r = await this.rpc('turn/start', { threadId: thread, environments: [], input: [{ type: 'text', text, text_elements: [] }] })
      const id = record(r.turn).id
      if (!this.question || typeof id !== 'string' || !id) throw Error('turn')
      this.question.turn = id
      return answer
    } catch {
      if (gen === this.generation) this.stop('failed')
      return { status: 'failed' }
    }
  }
}
