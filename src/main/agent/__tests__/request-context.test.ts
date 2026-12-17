import { it, expect, describe } from 'vitest'
import type { TranscriptEntry } from '../../../shared/types'
import { linkedRequest } from '../request-context'
import { registrationRefs, unsupportedAccountClaim, requestedSignup } from '../registration'

function chain(answer = 'No, nuova iscrizione'): TranscriptEntry[] {
  const agentId = 'a'
  return [
    { id: 1, agentId, kind: 'message', role: 'user', content: 'Creami la card gratuita su shop.example', createdAt: 1, meta: null },
    { id: 2, agentId, kind: 'send-message', role: 'assistant', content: 'Question', createdAt: 2,
      meta: { message: {type:'widget', options:[{ label: answer, value:'1' }]}, respondedValue:'1', requestRoot:1, continueSignup:true } },
    { id: 3, agentId, kind: 'event', role: 'system', content:'', meta:{turnEnd:'AWAITING_USER'}, createdAt: 3 },
    { id: 4, agentId, kind: 'message', role: 'user', content:answer, meta:{respondedTo:2}, createdAt: 4 }
  ]
}

describe('request continuity', () => {
  it('carries the exact request, without delegating to a new origin', () => {
    const current = linkedRequest(chain(), 4, 2, 'a', 5)!
    expect(current.sameRequest).toBe(true)
    expect(requestedSignup(current.text, 'https://shop.example/register')).toBe(true)
    expect(requestedSignup(current.text, 'https://store.example/register')).toBe(false)
  })
  it.each(['Annulla', 'Password recovery', 'Continua', 'Registrami su store.example', 'Nuova iscrizione e paga'])('keeps context only for %s', answer => {
    expect(linkedRequest(chain(answer), 4, 2, 'a', 5)?.sameRequest).toBe(false)
  })
  it('rejects a stale, superseded, forged or cross-agent answer', () => {
    expect(linkedRequest(chain(), 4, 2, 'b', 5)).toBeUndefined()
    expect(linkedRequest(chain(), 4, 2, 'a', 2_000_000)).toBeUndefined()
    const rows = chain()
    rows[2]!.meta = {turnEnd:'STOPPED'}
    expect(linkedRequest(rows, 4, 2, 'a', 5)).toBeUndefined()
    rows[2]!.meta = {turnEnd:'AWAITING_USER'}
    rows[3]!.content = 'Generane tu una'
    expect(linkedRequest(rows, 4, 2, 'a', 5)).toBeUndefined()
  })
  it('does not invent a confirmation field or choose between usernames', () => {
    const snap = '- textbox "Email" [ref=f1e1]\n- textbox "Scegli una password" [ref=f1e2]'
    expect(registrationRefs(snap)).toEqual({id:'new',username_ref:'f1e1',password_ref:'f1e2'})
    expect(registrationRefs(snap+'\n- textbox "Email" [ref=e3]')).toBeUndefined()
    expect(registrationRefs(snap+'\n- textbox "Current password" [ref=e3]')).toBeUndefined()
  })
  it('separates evidence of a conflict from successful registration', () => {
    const claim = 'Probabilmente l’email è già registrata.'
    expect(unsupportedAccountClaim(claim, 'present')).toBe(true)
    expect(unsupportedAccountClaim(claim, 'unknown')).toBe(true)
    expect(unsupportedAccountClaim(claim, 'conflict')).toBe(false)
    expect(unsupportedAccountClaim('Account created', 'verify-email')).toBe(true)
    expect(unsupportedAccountClaim('Account created', 'registered')).toBe(false)
  })
})

it('does not carry authority across a revised question or a different task',()=>{
  const trail = chain()
  trail[1]!.meta!.revision = 7
  expect(linkedRequest(trail,4,2,'a',5)?.sameRequest).toBe(false)
  trail[0]!.meta = {taskId:8}
  expect(linkedRequest(trail,4,2,'a',5)).toBeUndefined()
})
