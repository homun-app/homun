import {describe, expect, it, vi} from 'vitest'
import {checkGrants} from '../lib/grant-check'

const row = (id:number) => ({id})

describe('checkGrants', () => {
  it('revokes once then rereads', async () => {
    const grantRevoke = vi.fn(async () => ({ok:true}))
    const grantsList = vi.fn(async () => [row(2)])
    const res = await checkGrants({grantsList, grantRevoke}, 1)
    expect(res).toEqual({rows:[row(2)], error:null})
    expect(grantRevoke).toHaveBeenCalledTimes(1)
    expect(grantsList).toHaveBeenCalledTimes(1)
  })

  it('reports denial and still rereads', async () => {
    const grantsList = vi.fn(async () => [row(1)])
    const res = await checkGrants({grantsList, grantRevoke:async () => ({ok:false})}, 1)
    expect(res).toEqual({rows:[row(1)], error:'revoke'})
    expect(grantsList).toHaveBeenCalledTimes(1)
  })

  it('reports thrown revoke and still rereads', async () => {
    const grantsList = vi.fn(async () => [row(1)])
    const res = await checkGrants({grantsList, grantRevoke:async () => { throw new Error('boom') }}, 1)
    expect(res).toEqual({rows:[row(1)], error:'revoke'})
    expect(grantsList).toHaveBeenCalledTimes(1)
  })

  it('failed read yields null rows', async () => {
    const res = await checkGrants({grantsList:async () => { throw new Error('db') }, grantRevoke:async () => ({ok:true})}, 1)
    expect(res).toEqual({rows:null, error:'load'})
  })

  it('stale read reports revoke error without filtering rows', async () => {
    const res = await checkGrants({grantsList:async () => [row(1), row(2)], grantRevoke:async () => ({ok:true})}, 1)
    expect(res).toEqual({rows:[row(1), row(2)], error:'revoke'})
  })

  it('skips revoke when no id given', async () => {
    const grantRevoke = vi.fn(async () => ({ok:true}))
    const res = await checkGrants({grantsList:async () => [], grantRevoke})
    expect(res).toEqual({rows:[], error:null})
    expect(grantRevoke).not.toHaveBeenCalled()
  })
})
