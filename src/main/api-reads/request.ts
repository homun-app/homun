import { request } from 'node:https'
import { resolveHost, validatingLookup } from '../agent/web-tools'
import type { ReadOperation } from '../../shared/api-reads'

// One HTTPS hop. No cookies, proxy fallback, redirects or retry.
export async function fetchRead(op: ReadOperation, signal: AbortSignal, check: () => void, bearer?: string): Promise<string> {
  if ((op.requiresBearer || 'expiresAt' in op) && !bearer) throw Error('authorization')
  const body = op.query ? JSON.stringify({ query: op.query }) : undefined
  return new Promise((resolve, reject) => {
    const lookup = validatingLookup(async host => {
      const ips = await resolveHost(host, {})
      check()
      return ips
    }, false)
    const req = request(op.url, { agent: false, lookup: lookup as import('node:net').LookupFunction, method: op.method, signal,
      headers: { ...(bearer ? {Authorization: 'Bearer ' + bearer} : {}), Accept: 'application/json, application/graphql-response+json',
        ...(body ? {'Content-Type':'application/json','Content-Length': Buffer.byteLength(body)} : {}) }
    }, res => {
      const fail = () => { res.destroy(); reject(Error('response')) }
      if (res.statusCode !== 200 || !/^application\/(?:graphql-response\+)?json(?:;|$)/i.test(res.headers['content-type'] ?? '')) return fail()
      let size = 0
      const chunks: Buffer[] = []
      res.on('error', () => reject(Error('response')))
      res.on('aborted', fail)
      res.on('data', (b: Buffer) => {
        size += b.length
        if (size > 32000) return fail()
        chunks.push(b)
      })
      res.on('end', () => {
        try {
          check()
          const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (body && (!value?.data || value.errors)) throw Error('graphql')
          const output = JSON.stringify(body ? value.data : value)
          if (bearer && output.includes(bearer)) throw Error('reflected')
          resolve(output)
        } catch { reject(Error('data')) }
      })
    })
    req.on('error', () => reject(Error('request')))
    req.end(body)
  })
}
