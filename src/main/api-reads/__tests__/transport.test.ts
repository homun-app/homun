import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { fetchRead } from '../request'

const fake = vi.hoisted(()=>vi.fn())
vi.mock('node:https',()=>({request:fake}))
const url = 'https://inventory.example.org/items'
const replies = (statusCode: number, body: string, type='application/json') => {
  fake.mockReset()
  const end = vi.fn()
  fake.mockImplementation((_url, _options, callback) => {
    const req = Object.assign(new EventEmitter(), {end})
    const res = Object.assign(new EventEmitter(), {statusCode,headers:{'content-type':type},destroy:vi.fn()})
    queueMicrotask(() => {
      callback(res)
      res.emit('data',Buffer.from(body))
      res.emit('end')
    })
    return req
  })
  return end
}
const read=()=>fetchRead({method:'GET',url},new AbortController().signal,()=>{})
it('sends only the selected query to the fixed destination',async()=>{
  const end=replies(200,'{"data":{"total":23}}','application/graphql-response+json')
  const query='{ total }'
  expect(await fetchRead({method:'POST',url,query},new AbortController().signal,()=>{})).toBe('{"total":23}')
  expect(fake.mock.calls[0][0]).toBe(url)
  const opts=fake.mock.calls[0][1]
  expect(opts.method).toBe('POST')
  expect(opts.agent).toBe(false)
  expect(Object.keys(opts.headers).sort()).toEqual(['Accept','Content-Length','Content-Type'])
  expect(end).toHaveBeenCalledWith(JSON.stringify({query}))
})
it.each([301,302,307,401,403,429,503])('stops at HTTP %s, no retry',async status=>{
  replies(status,'{}')
  await expect(read()).rejects.toThrow()
  expect(fake).toHaveBeenCalledOnce()
})
it('rejects large, invalid or partial responses',async()=>{
  replies(200,JSON.stringify('x'.repeat(32001)))
  await expect(read()).rejects.toThrow()
  replies(200,'<html>', 'text/html')
  await expect(read()).rejects.toThrow()
  replies(200,'{')
  await expect(read()).rejects.toThrow()
  replies(200,'{"data":{"total":3},"errors":[{}]}')
  await expect(fetchRead({method:'POST',url,query:'{ total }'},new AbortController().signal,()=>{})).rejects.toThrow()
})

it('sends the placeholder as a Bearer Authorization header', async () => {
  replies(200, '{}');
  await fetchRead({ method: 'GET', url }, new AbortController().signal, () => {}, 'test-placeholder-12345');
  expect(fake.mock.calls[0][1].headers.Authorization).toBe('Bearer test-placeholder-12345');
});

it('rejects a body that directly reflects the placeholder without leaking it', async () => {
  replies(200, '{"echo":"test-placeholder-12345"}');
  const error = await fetchRead({ method: 'GET', url }, new AbortController().signal, () => {}, 'test-placeholder-12345').catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).not.toContain('test-placeholder-12345');
});

it('rejects a JSON-escaped reflection of the placeholder without leaking it', async () => {
  replies(200, '"test-placeholder-1234\\u0035"');
  const error = await fetchRead({ method: 'GET', url }, new AbortController().signal, () => {}, 'test-placeholder-12345').catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).not.toContain('test-placeholder-12345');
});

it('rejects a redirect without retrying the request', async () => {
  replies(302, '');
  await expect(fetchRead({ method: 'GET', url }, new AbortController().signal, () => {}, 'test-placeholder-12345')).rejects.toThrow();
  expect(fake).toHaveBeenCalledTimes(1);
});
