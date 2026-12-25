import { describe, expect, it } from 'vitest'
import { validDevice } from '../device'

const URL_ = 'https://auth.openai.com/codex/device'
const ok = (code: string) => ({ url: URL_, code })

describe('validDevice', () => {
  it('accepts XXXX-XXXXX and XXXX-XXXX uppercase alphanumeric codes', () => {
    expect(validDevice({ verificationUrl: URL_, userCode: 'ABCD-EFGHI' })).toEqual(ok('ABCD-EFGHI'))
    expect(validDevice({ verificationUrl: URL_, userCode: 'ABCD-EFGH' })).toEqual(ok('ABCD-EFGH'))
    expect(validDevice({ verificationUrl: URL_, userCode: 'A1B2-C3D4E' })).toEqual(ok('A1B2-C3D4E'))
    expect(validDevice({ verificationUrl: URL_, userCode: '1234-56789' })).toEqual(ok('1234-56789'))
  })

  it('rejects non-record and missing-field input', () => {
    for (const bad of [
      null, undefined, 42, true, '', URL_,
      [], [URL_, 'ABCD-EFGH'],
      {}, { verificationUrl: URL_ }, { userCode: 'ABCD-EFGH' },
    ]) {
      expect(validDevice(bad)).toBeNull()
    }
  })

  it('rejects non-string fields', () => {
    expect(validDevice({ verificationUrl: 1, userCode: 'ABCD-EFGH' })).toBeNull()
    expect(validDevice({ verificationUrl: URL_, userCode: 12345678 })).toBeNull()
    expect(validDevice({ verificationUrl: null, userCode: null })).toBeNull()
  })

  it.each([
    '',
    'http://auth.openai.com/codex/device',
    'https://auth.openai.com/codex/device/',
    'https://auth.openai.com/codex/device?x=1',
    'https://auth.openai.com/codex/device#frag',
    'https://auth.openai.com/codex/Device',
    'https://auth.openai.com/codex/devices',
    'https://auth.openai.com:443/codex/device',
    'HTTPS://AUTH.OPENAI.COM/codex/device',
    'https://auth.openai.com@evil.com/codex/device',
    'https://auth.openai.com.evil.com/codex/device',
    'https://evil.com/codex/device',
    ' https://auth.openai.com/codex/device',
    'https://auth.openai.com/codex/device ',
    'https://auth.openai.com/codex/device\n',
    '\nhttps://auth.openai.com/codex/device',
    'https://auth.openai.com/codex/device\r\n',
    'https://auth.openai.com/codex/\ndevice',
  ])('rejects verificationUrl %j without repair', (verificationUrl) => {
    expect(validDevice({ verificationUrl, userCode: 'ABCD-EFGH' })).toBeNull()
  })

  it.each([
    '',
    'abcd-efghi',
    'ABCD-efghi',
    'ABC-EFGHI',
    'ABCDE-FGHI',
    'ABCD-EFG',
    'ABCD-EFGHIJ',
    'ABCDEFGH',
    'ABCD_EFGHI',
    'ABCD--EFGHI',
    'ABCD EFGHI',
    ' ABCD-EFGHI',
    'ABCD-EFGHI ',
    'ABCD-EFGHÍ',
    'ABCD-EFGH\n',
    '\nABCD-EFGHI',
    'ABCD\n-EFGHI',
    'ABCD-EFGH\r\n',
    'ABCD-EFGH\u2028',
  ])('rejects userCode %j without repair', (userCode) => {
    expect(validDevice({ verificationUrl: URL_, userCode })).toBeNull()
  })
})
