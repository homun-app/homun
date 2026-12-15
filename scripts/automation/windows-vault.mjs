import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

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
    const entry = items.find(item => item.kind === 'login' && item.key === id)
    // hasTotp requires decrypting the saved login without returning its values.
    assert.ok(entry?.hasTotp === true, 'Cannot decrypt the saved login')
    assert.ok(!['username','password','totp'].some(key => key in entry))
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
  return async reopened => {
    await verify(reopened)
    for (const [kind, key] of [['login', id], ['contact', contact.id]]) {
      assert.ok(await reopened.rpc(`vaultDeleteItem("${kind}", ${JSON.stringify(key)})`))
    }
    const items = await reopened.rpc('vaultItems()')
    assert.ok(!items.some(item => item.key === id || item.key === contact.id))
    console.log('Windows safeStorage verified: synthetic login and contact recovered after restart and deleted')
  }
}
