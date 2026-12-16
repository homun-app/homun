import type { Condition } from './sheets/model'

export const ANALYSIS_FILES = 10
export const ANALYSIS_BYTES = 32 * 1024 * 1024
export const CHUNK = 512 * 1024
export type LibraryRef = { id: string; version: number; digest: string }
export type PrivateSource = { root: number; index: number }
export type ChatFile = PrivateSource & { group: number; team: string; createdAt: number; file: Attachment }
export type Attachment = { source?: PrivateSource; name: string; size: number; library?: LibraryRef }
export type Submission = { recipient: string; batch: string; files: Attachment[] }
export type Transfer = { group: number } & (
  | { op: 'write'; recipient: string; batch: string; index: number; offset: number; data: string }
  | { op: 'discard'; batch: string }
  | { op: 'read'; root: number; index: number; offset: number }
  | { op: 'library'; id: string; version: number; offset: number; digest?: string }
)
export type TransferResult = { data: string; file: Attachment } | null
export type Evidence = { index: number } & (
  { page: number; quote: string } | { conditions: Condition[]; count: number }
)
export type Packet = {
  files: Attachment[]
  name: string
  status: 'pending' | 'unavailable' | 'failed' | 'answered'
  evidence?: Evidence[]
}
