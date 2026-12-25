import { describe, expect, it } from 'vitest'
import { refusedForm, sameRegistration, type RegistrationForm } from '../registration'

const form = (extra: Partial<RegistrationForm> = {}): RegistrationForm => ({
  base: 'form', control: 'button', alerts: 'none', refusal: false, blocked: false, password: false,
  fields: [{ hash: 'ada', fixed: true, reported: false }, { hash: '1/2/90', fixed: false, reported: false }], ...extra
})
const [email, birth] = form().fields as [RegistrationForm['fields'][0], RegistrationForm['fields'][0]]

describe('a registration form the site refused', () => {
  it('needs new evidence of refusal on the page', () => {
    expect(refusedForm(form(), form({ alerts: 'bad password', refusal: true }))).toBe(true)
    expect(refusedForm(form(), form({ blocked: true }))).toBe(true)
    // An alert without a refusal, one that was already there, or no evidence.
    expect(refusedForm(form(), form({ alerts: 'link sent' }))).toBe(false)
    expect(refusedForm(form({ alerts: 'old' }), form({ alerts: 'old', refusal: true }))).toBe(false)
    // The browser blocks a form only while it still holds what was submitted.
    expect(refusedForm(form(), form({ blocked: true, fields: [email, { ...birth, hash: '' }] }))).toBe(false)
    expect(refusedForm(null, form({ alerts: 'x', refusal: true }))).toBe(false)
    expect(refusedForm(form(), null)).toBe(false)
  })
  it('keeps the approval only for the same form, apart from the fields the site reported', () => {
    const refused = form({ fields: [email, { ...birth, reported: true }] })
    const corrected = form({ fields: [email, { ...birth, hash: '01/02/1990' }] })
    expect(sameRegistration(form(), refused, form())).toBe(true)
    expect(sameRegistration(form(), refused, corrected)).toBe(true)
    expect(sameRegistration(form(), form(), corrected)).toBe(false)
    expect(sameRegistration(form(), refused, form({ base: 'other terms' }))).toBe(false)
    expect(sameRegistration(form(), refused, form({ control: 'other button' }))).toBe(false)
    expect(sameRegistration(form({ control: '' }), refused, form({ control: '' }))).toBe(false)
    expect(sameRegistration(form(), refused, null)).toBe(false)
  })
  it('asks again when the account itself changes, even if the site reported it', () => {
    const refused = form({ fields: [{ ...email, reported: true }, birth] })
    expect(sameRegistration(form(), refused, form({ fields: [{ ...email, hash: 'bob' }, birth] }))).toBe(false)
    expect(sameRegistration(form(), refused, form({ fields: [email] }))).toBe(false)
  })
})
