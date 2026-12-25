export interface ReadOperation {
  method: 'GET' | 'POST'
  url: string
  query?: string
  requiresBearer?: true
}
export interface ActiveRead extends ReadOperation {
  id: string
  owner: string
  expiresAt?: number
}
export type ReadEdit =
  | { kind: 'list' }
  | { kind: 'preview'; json: string; endpoint: string }
  | { kind: 'add'; json: string; endpoint: string; owner: string; operation: ReadOperation; bearer?: string }
  | { kind: 'remove'; id: string }
export interface ReadResult {
  active: ActiveRead[]
  preview?: ReadOperation[]
  failed?: boolean
}
