import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Only the public VaultItemInfoUi fields may cross this checkpoint.
const metadataFields = new Set(['kind', 'key', 'label', 'id', 'name', 'origins', 'hasTotp', 'createdAt', 'favorite'])

function validMetadata(row) {
  return Object.keys(row).every(key => metadataFields.has(key)) &&
    ['label', 'id', 'name'].every(key => !(key in row) || typeof row[key] === 'string') &&
    (!('createdAt' in row) || Number.isFinite(row.createdAt)) &&
    ['hasTotp', 'favorite'].every(key => !(key in row) || typeof row[key] === 'boolean') &&
    (!('origins' in row) || (Array.isArray(row.origins) && row.origins.every(origin => typeof origin === 'string')))
}

// Keep assertion output free of row contents, even for malformed snapshots.
export function verifyVaultMetadata(items, loginId, contactId) {
  assert.ok(Array.isArray(items) && typeof loginId === 'string' && loginId.trim() &&
    typeof contactId === 'string' && contactId.trim() && loginId !== contactId, 'Invalid vault checkpoint')
  let logins = 0, contacts = 0
  for (const row of items) {
    assert.ok(row && typeof row === 'object' && !Array.isArray(row) &&
      ['login', 'contact', 'secret'].includes(row.kind) && typeof row.key === 'string' && row.key.trim(),
      'Invalid vault metadata')
    assert.ok(!['username', 'password', 'totp'].some(field => field in row), 'Unexpected credential field')
    assert.ok(validMetadata(row), 'Unexpected vault metadata')
    if (row.key === loginId) {
      // hasTotp requires decryption without exposing the login values.
      assert.ok(row.kind === 'login' && row.hasTotp === true, 'Cannot decrypt the saved login')
      logins++
    }
    if (row.key === contactId) {
      assert.ok(row.kind === 'contact', 'Invalid contact metadata')
      contacts++
    }
  }
  assert.ok(logins === 1 && contacts === 1, 'Missing or duplicate vault item')
}

// A successful final launch must not mask a broken intermediate one.
export function withVaultCheck(vault, recover) {
  return async session => {
    await vault.verify(session)
    return recover(session)
  }
}

// Use only the disposable Windows user. No account or real login is involved.
export async function checkVault(s, profile, env) {
  assert.equal(process.platform, 'win32')
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(env.SANDBOT_TEST_USER_DATA, profile)
  assert.ok(!env.SANDBOT_TEST_FAKE_SAFESTORAGE)
  const marker = randomBytes(20).toString('hex')
  const notes = 'Caffè · 東京 · ' + marker.repeat(102)
  const login = {
    label: 'Preview fixture', origins: ['https://preview.example.invalid'],
    username: 'test-' + marker, password: randomBytes(24).toString('hex'),
    totp: Array.from(randomBytes(32), n => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[n % 32]).join('')
  }
  const { id } = await s.rpc(`vaultSaveLogin(${JSON.stringify(login)})`)
  const contact = await s.rpc(`vaultSaveContact(${JSON.stringify({name:'Preview', notes})})`)
  assert.ok(id && contact.id)
  async function verify(session) {
    const items = await session.rpc('vaultItems()')
    verifyVaultMetadata(items, id, contact.id)
    const saved = await session.rpc(`vaultGetContact(${JSON.stringify(contact.id)})`)
    assert.ok(saved?.notes === notes, 'Contact did not round-trip')
    const data = join(profile, 'data')
    const keys = JSON.parse(readFileSync(join(data, 'keys.json'), 'utf8'))
    assert.equal(keys.version, 1)
    assert.ok(keys['sandbot-vault-key'], 'Missing safeStorage envelope')
    assert.ok(!existsSync(env.SANDBOT_TEST_FAKE_KEYCHAIN), 'Unexpected legacy key fallback')
    for (const file of ['sandbot.db', 'sandbot.db-wal', 'keys.json']) {
      const path = join(data, file)
      if (file.endsWith('-wal') && !existsSync(path)) continue
      const bytes = readFileSync(path)
      for (const value of [marker, login.password, login.totp]) {
        assert.ok(!bytes.includes(value) && !bytes.includes(value,'utf16le') && !JSON.stringify(items).includes(value),
          'Synthetic credential visible in storage or metadata')
      }
    }
  }
  await verify(s)
  async function remove(reopened) {
    for (const [kind, key] of [['login', id], ['contact', contact.id]]) {
      assert.ok(await reopened.rpc(`vaultDeleteItem("${kind}", ${JSON.stringify(key)})`))
    }
    const items = await reopened.rpc('vaultItems()')
    assert.ok(!items.some(item => item.key === id || item.key === contact.id))
    console.log('Windows safeStorage verified: synthetic login and contact recovered after restart and deleted')
  }
  return { verify, remove }
}
