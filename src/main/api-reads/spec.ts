import { isIP } from 'node:net'
import type { ReadOperation } from '../../shared/api-reads'
import { queries } from './queries'

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function endpoint(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 200 ||
      !/^https:\/\/[a-z0-9.-]+(?:\/[a-zA-Z0-9._~-]+)*\/?$/.test(raw)) throw Error('url')
  const url = new URL(raw)
  if (isIP(url.hostname) || !url.hostname.includes('.') || url.hostname.endsWith('.local') ||
      url.hostname.endsWith('.localhost') || url.hostname.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) ||
      url.href !== (raw === url.origin ? raw + '/' : raw)) throw Error('destination')
  return raw
}

const empty = (v: unknown) => v === undefined || (Array.isArray(v) && !v.length)

// A single named HTTP Bearer scheme can request a user-supplied token.
// Never import a credential, fetch a reference or infer alternative schemes.
function bearer(spec: Record<string, unknown>, security: unknown): boolean {
  if (!Array.isArray(security) || security.length !== 1 || !object(security[0])) return false
  const names = Object.keys(security[0])
  if (names.length !== 1 || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(names[0])) return false
  const scopes = security[0][names[0]]
  if (!Array.isArray(scopes) || scopes.length || !object(spec.components)) return false
  const schemes = spec.components.securitySchemes
  if (!object(schemes) || !Object.hasOwn(schemes,names[0])) return false
  const scheme = schemes[names[0]]
  return object(scheme) && scheme.type === 'http' && scheme.scheme === 'bearer' && scheme.$ref === undefined
}

// The document is data. Never follow references, discover endpoints or accept
// embedded secrets, request parameters, templates or operation-specific server overrides.
export function preview(json: string, address: string): ReadOperation[] {
  if (typeof json !== 'string' || Buffer.byteLength(json) > 1024 * 1024 || typeof address !== 'string') throw Error('size')
  const spec: unknown = JSON.parse(json)
  if (!object(spec)) throw Error('format')
  if (spec.openapi === undefined) {
    const url = endpoint(address)
    return queries(spec).filter(q => q.length <= 180).map(query => ({method:'POST', url, query}))
  }
  if (typeof spec.openapi !== 'string' || !/^3\.[01]\.\d+$/.test(spec.openapi) || !object(spec.paths) ||
      (!empty(spec.security) && !bearer(spec, spec.security)) || !Array.isArray(spec.servers) || spec.servers.length !== 1 || !object(spec.servers[0])) throw Error('format')
  const base = endpoint(spec.servers[0].url).replace(/\/$/, '')
  const ops: ReadOperation[] = []
  for (const [path, item] of Object.entries(spec.paths)) {
    if (!object(item) || !object(item.get) || !path.startsWith('/') || path.startsWith('//') ||
        item.$ref !== undefined || item.servers !== undefined || !empty(item.parameters)) continue
    const get = item.get
    const security = get.security === undefined ? spec.security : get.security
    const requiresBearer = bearer(spec,security)
    if ((!empty(security) && !requiresBearer) || !empty(get.parameters) || get.servers !== undefined ||
        get.requestBody !== undefined || get.$ref !== undefined || get.deprecated || get.callbacks !== undefined) continue
    try { ops.push({method:'GET', url:endpoint(base + path), ...(requiresBearer ? {requiresBearer:true as const} : {})}) } catch { continue }
    if (ops.length >= 50) break
  }
  return ops
}
