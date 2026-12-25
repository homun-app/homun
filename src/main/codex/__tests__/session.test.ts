import { describe, expect, it, vi } from 'vitest'
import { QuickSession, type Start } from '../session'

const frame = () => ({
  isolatedDynamicTools: true, modelProvider: 'openai', approvalPolicy: 'never',
  thread: { id: 'thread', ephemeral: true }, sandbox: { type: 'readOnly', networkAccess: false },
  instructionSources: [], runtimeWorkspaceRoots: []
})
const login = { type: 'chatgptDeviceCode', loginId: 'login', verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'ABCD-12345' }
function setup() {
  let receive!: Parameters<Start>[0]
  let account: unknown = null
  let thread = frame()
  const close = vi.fn()
  const packets: Record<string, unknown>[] = []
  const session = new QuickSession(listener => {
    receive = listener
    return { close, send(packet) {
      packets.push(packet)
      if (!packet.id) return
      const result = packet.method === 'account/read' ? { account } : packet.method === 'thread/start' ? thread :
        packet.method === 'account/login/start' ? login : packet.method === 'turn/start' ? { turn: { id: 'turn' } } : {}
      queueMicrotask(() => listener({ id: packet.id, result }))
    } }
  })
  const notify = (method: string, params: unknown) => receive({ method, params })
  const ready = async () => {
    expect(await session.connect()).toEqual({ status: 'waiting', code: 'ABCD-12345' })
    account = { type: 'chatgpt', email: 'private' }
    notify('account/login/completed', { loginId: 'login', success: true })
    await new Promise(resolve => setImmediate(resolve))
    expect(session.status()).toEqual({ status: 'ready' })
  }
  return { session, close, packets, notify, ready, emit: (p: Record<string,unknown>) => receive(p),
    use: (a: unknown) => { account = a }, change: (t: typeof thread) => { thread = t } }
}
describe('Codex quick question', () => {
  it('only sends the explicit question, ignores commentary and never caches the answer', async () => {
    const h = setup()
    await h.ready()
    const result = h.session.ask('one')
    expect(await h.session.ask('two')).toEqual({ status: 'failed' })
    await new Promise(resolve => setImmediate(resolve))
    expect(h.packets.at(-1)?.params).toEqual({ threadId: 'thread', environments: [], input: [{type:'text',text:'one',text_elements:[]}] })
    for (const phase of ['final_answer','commentary']) h.notify('item/completed', {
      threadId: 'thread', turnId: 'turn', item: { type: 'agentMessage', text: phase, phase }
    })
    h.notify('turn/completed',{threadId:'thread',turn:{id:'turn',status:'completed'}})
    expect(await result).toEqual({ status: 'ready', answer: 'final_answer' })
    expect(h.session.status()).toEqual({ status: 'ready' })
    h.session.stop()
  })
  it('rejects inherited login and never opens a device flow', async () => {
    const h = setup()
    h.use({type:'chatgpt'})
    expect(await h.session.connect()).toEqual({status:'failed'})
    expect(h.packets.some(p=>p.method==='account/login/start')).toBe(false)
  })
  it('stops on expiration, without retry or use of API keys', async () => {
    const h = setup()
    await h.ready()
    h.use({ type: 'apiKey' })
    expect(await h.session.ask('private')).toEqual({ status:'failed' })
    expect(JSON.stringify(h.packets)).not.toContain('private')
    expect(h.close).toHaveBeenCalledOnce()
  })
  it.each([{isolatedDynamicTools:false},{sandbox:{ type:'readOnly',networkAccess:true }},{thread:{id:'thread',ephemeral:false}},{approvalPolicy:'on-request'}])('checks isolation before sending %j', async patch => {
    const h = setup()
    await h.ready()
    h.change({...frame(), ...patch})
    expect(await h.session.ask('private')).toEqual({status:'failed'})
    expect(JSON.stringify(h.packets)).not.toContain('private')
  })
  it('ignores a late login after cancellation', async () => {
    const h = setup()
    await h.session.connect()
    h.session.stop()
    h.notify('account/login/completed',{loginId:'login',success:true})
    expect(h.session.status()).toEqual({status:'idle'})
  })
  it('rejects tool requests and discards the question', async () => {
    const h = setup()
    await h.ready()
    const answer = h.session.ask('question')
    await new Promise(resolve => setImmediate(resolve))
    h.emit({id:42,method:'item/tool/call'})
    expect(await answer).toEqual({status:'failed'})
    expect(h.close).toHaveBeenCalledOnce()
  })
  it('stops at the first unexpected action even if the host claims success', async () => {
    const h = setup()
    await h.ready()
    const result = h.session.ask('one')
    await new Promise(resolve => setImmediate(resolve))
    h.notify('item/started',{threadId:'thread',turnId:'turn',item:{type:'webSearch'}})
    h.notify('turn/completed',{threadId:'thread',turn:{id:'turn',status:'completed'}})
    expect(await result).toEqual({status:'failed'})
    expect(h.close).toHaveBeenCalledOnce()
  })
  it('expires the code', async () => {
    vi.useFakeTimers()
    try {
      const h = setup()
      await h.session.connect()
      vi.advanceTimersByTime(900001)
      expect(h.session.status()).toEqual({status:'failed'})
      expect(h.close).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
})
