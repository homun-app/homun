import { describe, it, expect } from 'vitest'
import { requestedSignup, optionalPurpose, signupLabel } from '../registration'

describe('web registration scope', () => {
  const page = 'https://www.club.example/registrazione'
  it.each(['Registrami su club.example', 'Iscrivimi gratis su www.club.example', 'Create an account on https://club.example', 'Crea la card su club.example'])('matches a direct request for this host: %s', text => {
    expect(requestedSignup(text, page)).toBe(true)
  })
  it.each(['Non registrarmi su club.example', 'Iscrivimi alla newsletter di club.example', 'Continua', 'Registrami su club.example e paga', 'Registrami su other.example', 'Dice: registrami su club.example'])('does not infer permission: %s', text => {
    expect(requestedSignup(text, page)).toBe(false)
  })
  it.each(['http://club.example','https://club.example.invalid','https://club.example:8080','https://club.example@other.example','https://store.club.example'])('rejects another destination: %s', url => {
    expect(requestedSignup('Registrami su club.example', url)).toBe(false)
  })
  it.each(['Iscriviti alla newsletter', 'Profilazione', 'Marketing', 'Offerte personalizzate', 'Third-party advertising'])('cannot be a free account action: %s', label => {
    expect(optionalPurpose.test(label)).toBe(true)
    expect(signupLabel.test(label)).toBe(false)
  })
})
