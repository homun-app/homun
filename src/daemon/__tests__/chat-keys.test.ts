import { afterEach, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chatProtection, unlockChats } from '../chat-keys'
import { safeStorageBackendForEnv, setMasterKeyStorage } from '../master-keys'
import { attachChatKey, chatConfig, openChatText } from '../../main/store/chat-protection'

const base = mkdtempSync(join(tmpdir(), 'chat-keys-'))
const dir = join(base, 'profile')
const file = join(dir, 'sandbot.db')
const keyFile = join(base, 'separate.key')
const wrong = join(base, 'wrong.key')
afterEach(() => {
  setMasterKeyStorage(null)
  rmSync(base, { recursive: true, force: true })
})

it('requires verification and confirmation, aborts incomplete conversion and recovers before workers start', async () => {
  mkdirSync(dir)
  writeFileSync(wrong, 'invalid')
  const storage = Object.assign(safeStorageBackendForEnv(null, { SANDBOT_TEST_FAKE_SAFESTORAGE: base })!, {
    getSelectedStorageBackend: () => 'gnome_libsecret'
  })
  setMasterKeyStorage(storage)
  let db = new DatabaseSync(file)
  db.exec(`CREATE TABLE entries(id INTEGER PRIMARY KEY,agent_id TEXT,content TEXT,meta TEXT,kind TEXT);
    CREATE TABLE group_messages(id INTEGER PRIMARY KEY,group_id INTEGER,text TEXT);
    INSERT INTO entries VALUES(1,'alpha','Caffè','{}','message')`)
  let confirmations = 0, invalid = 0
  const dialogs = {
    save: async () => keyFile, select: async () => keyFile,
    confirm: async () => { confirmations++; return true }, invalid: async () => { invalid++ }
  }
  expect(await chatProtection(db, dir, 'enable', { ...dialogs, save: async () => join(dir, 'local.key') })).toBe('location')
  expect(await chatProtection(db, dir, 'enable', { ...dialogs, save: async () => keyFile+'1', select: async () => wrong })).toBe('failed')
  expect(confirmations).toBe(0)
  expect(await chatProtection(db, dir, 'enable', { ...dialogs, save: async () => keyFile+'2', select: async () => keyFile+'2', confirm: async () => false })).toBe('cancelled')
  expect(chatConfig(db)).toBeNull()
  // Missing jobs table fails the last migration step. All preceding changes must roll back.
  expect(await chatProtection(db, dir, 'enable', { ...dialogs, save: async () => keyFile+'3', select: async () => keyFile+'3' })).toBe('failed')
  expect(chatConfig(db)).toBeNull()
  const raw = () => db.prepare('SELECT content FROM entries WHERE id=1').get()!.content
  expect(raw()).toBe('Caffè')
  db.exec('CREATE TABLE jobs(id INTEGER PRIMARY KEY,agent_id TEXT,payload_json TEXT)')
  expect(await chatProtection(db, dir, 'enable', dialogs)).toBe('active')
  expect(confirmations).toBe(2)
  expect(raw()).toBeInstanceOf(Uint8Array)
  db.close()
  const normal = await unlockChats(dir)
  expect(normal).toBeDefined()
  db = new DatabaseSync(file)
  expect(() => db.exec("UPDATE entries SET content='other'")).toThrow()
  attachChatKey(db, normal!.key)
  expect(openChatText(db,'entries','alpha',1,raw())).toBe('Caffè')
  expect(() => openChatText(db,'entries','beta',1,raw())).toThrow()
  db.exec("UPDATE entries SET content='new'")
  db.close()
  setMasterKeyStorage({ ...storage, decryptString: () => { throw Error('Device unavailable') } })
  await expect(unlockChats(dir)).rejects.toThrow('Chat locked')
  await expect(unlockChats(dir, { ...dialogs, select: async () => undefined })).rejects.toThrow('Chat locked')
  let reads = 0
  const recovered = await unlockChats(dir, { ...dialogs, select: async () => {
    if (!reads++) return wrong
    setMasterKeyStorage(storage)
    return keyFile
  } })
  expect(invalid).toBe(1)
  expect(recovered!.key.equals(normal!.key)).toBe(true)
  expect((await unlockChats(dir))!.config).toBe(recovered!.config)
  db = new DatabaseSync(file)
  attachChatKey(db, recovered!.key)
  expect(openChatText(db,'entries','alpha',1,raw())).toBe('new')
  db.close()
})
