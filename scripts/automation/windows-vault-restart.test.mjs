import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyVaultMetadata } from './windows-vault.mjs'

// Contract: items is an array of plain rows { kind, key, ... }. Exactly one row is { kind: 'login', key: loginId } with
// hasTotp === true, exactly one is { kind: 'contact', key: contactId }, and no row carries username, password or totp.
const LOGIN = 'login-0001'
const CONTACT = 'contact-0002'
const FORBIDDEN = ['username', 'password', 'totp']
const marker = (field) => `syn-${field}-4f1c9e`; // synthetic stand-in for a secret value
const row = (kind, key, extra = {}) => ({ kind, key, ...extra })
const login = (extra = {}) => row('login', LOGIN, { hasTotp: true, ...extra })
const contact = (extra = {}) => row('contact', CONTACT, extra)

// Demands a rejection; the caught error is inspected for markers and never handed to an assertion.
function mustReject(label, items, loginId = LOGIN, contactId = CONTACT) {
  let err
  try { verifyVaultMetadata(items, loginId, contactId); } catch (e) { err = e; }
  assert.ok(err instanceof Error, `${label}: expected a rejection`)
  assert.ok(!FORBIDDEN.some((f) => String(err.message).includes(marker(f))), `${label}: echoes a marker`)
}

test('accepts exactly one login with hasTotp true and one contact, plus harmless extras', () => {
  const valid = [[login(), contact()], [contact({ label: 'Support' }), login({ label: 'Work', favorite: false })],
    [row('secret', 'extra'), row('contact', 'contact-0009'), contact(), login(), row('login', 'login-0009', { hasTotp: false })]]
  for (const [i, items] of valid.entries()) assert.equal(verifyVaultMetadata(items, LOGIN, CONTACT), undefined, `case ${i}: expected undefined`)
})

test('rejects missing, misfiled, duplicated or TOTP-less key rows', () => {
  const cases = [
    ['empty', []], ['no login', [contact()]], ['no contact', [login()]],
    ['contact filed as login', [row('login', CONTACT), login()]], ['login twice', [login(), contact(), login()]],
    ['login twice, one TOTP-less', [row('login', LOGIN), login(), contact()]], ['contact twice', [contact(), login(), contact()]],
    ['no hasTotp', [row('login', LOGIN), contact()]], ...[null, false, 1, 'true'].map((v) => [`hasTotp ${JSON.stringify(v)}`, [login({ hasTotp: v }), contact()]]),
  ]
  for (const [label, items] of cases) mustReject(label, items)
})

test('rejects a username, password or totp field on any row, whatever its value', () => {
  for (const field of FORBIDDEN) {
    for (const value of [null, undefined, '', marker(field)]) {
      mustReject(`login.${field}`, [login({ [field]: value }), contact()])
      mustReject(`contact.${field}`, [login(), contact({ [field]: value })])
      mustReject(`secret.${field}`, [login(), contact(), row('secret', 'extra', { [field]: value })])
    }
  }
})

test('rejects malformed lists, rows and keys', () => {
  for (const items of [undefined, null, {}, new Set([login(), contact()])]) mustReject('malformed list', items)
  for (const bad of [null, 'row', 7, [], { kind: 'note' }, { key: 'note-0009' }, { kind: 'note', key: 'extra' }]) mustReject('malformed row', [login(), contact(), bad])
  mustReject('numeric key', [row('login', 1, { hasTotp: true }), contact()], '1')
  mustReject('null id and key', [row('login', null, { hasTotp: true }), contact()], null)
})

test('each vault row exposes only typed metadata after restart', () => {
  const valid = [login({ origins: ['https://a.test'], id: LOGIN, label: 'Work', createdAt: 123 }),
    contact({ name: 'Support' }), row('secret', 'extra', { name: 'extra' })]
  verifyVaultMetadata(valid, LOGIN, CONTACT)
  const value = marker('password')
  for (const patch of [
    { extra: value }, { origins: value }, { origins: ['https://a.test', { host: value }] },
    { id: 7 }, { name: [value] }, { label: { value } }, { createdAt: value },
    { createdAt: NaN }, { createdAt: Infinity }, { hasTotp: 1 }, { favorite: value }
  ]) {
    for (const [i, item] of valid.entries()) {
      mustReject(item.kind + '.' + Object.keys(patch)[0], valid.with(i, { ...item, ...patch }))
    }
  }
})
