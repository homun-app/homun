export type QuickAction = 'status' | 'connect' | 'open' | 'disconnect' | 'ask'
export type QuickStatus = 'unavailable' | 'idle' | 'connecting' | 'waiting' | 'ready' | 'busy' | 'failed'
export interface QuickReply {
  status: QuickStatus
  code?: string
  answer?: string
}
