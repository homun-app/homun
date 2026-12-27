import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { TEST_TMP_BASE } from '../../../test-tmp'

const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-take-out-'))
const { setDataDir, setSetting } = await import('../../store/db')
setDataDir(join(dir, 'data'))
const { setActiveEngineForTests } = await import('../engine')
const { copyBoxOntoMac, setDockerRunnerForTests } = await import('../index')
const { saveFileFromBox } = await import('../../agent/library')
const { libraryItemDir, listLibraryItems } = await import('../../store/library')

const bytes = Buffer.from([0, 255, 10, 13])
const mac = join(dir, 'mac')
beforeEach(() => { mkdirSync(mac, { recursive: true }); setActiveEngineForTests('apple-container'); setSetting('sandbox.mode', 'box') })
afterEach(() => { setDockerRunnerForTests(null); setActiveEngineForTests(null); rmSync(mac, { recursive: true, force: true }) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

// Seen on Apple's engine: its copy command answers «path not found» for every file of the bots' volume.
const computer = (whole: boolean) => setDockerRunnerForTests(async (argv, opts) => {
  const done = (stdout = '', exitCode = 0, stderr = '') => ({ stdout, stderr, exitCode, signal: null })
  if (argv[0] === 'cp') return done('', 1, 'copy: path not found')
  if (argv.includes('stat')) return done(String(bytes.length))
  if (opts?.stdoutFile) { writeFileSync(opts.stdoutFile, whole ? bytes : bytes.subarray(0, 2), { flag: 'wx' }); return done('', whole ? 0 : 1) }
  return done('true')
})

it('saves a file of the bots on the Mac whole, and leaves nothing of one that breaks off', async () => {
  computer(true)
  await copyBoxOntoMac('agent_a', '/box/home/agent_a/foto.png', join(mac, 'foto.png'))
  expect(readFileSync(join(mac, 'foto.png'))).toEqual(bytes)
  computer(false)
  await expect(copyBoxOntoMac('agent_a', '/box/home/agent_a/rotta.png', join(mac, 'rotta.png'))).rejects.toThrow('read from the box failed')
  expect(readdirSync(mac)).toEqual(['foto.png'])
})

it('puts a file of the bots in the library whole, and says when it cannot', async () => {
  computer(true)
  const saved = await saveFileFromBox('agent_a', { path: 'foto.png' })
  if (!saved.ok) throw new Error(saved.error)
  expect(readFileSync(join(libraryItemDir(saved.value.id), saved.value.name))).toEqual(bytes)
  const before = listLibraryItems().length
  computer(false)
  expect(await saveFileFromBox('agent_a', { path: 'rotta.png' })).toMatchObject({ ok: false, error: expect.stringContaining('copy from the computer failed') })
  expect(listLibraryItems()).toHaveLength(before)
  expect(existsSync(join(mac, 'rotta.png'))).toBe(false)
})
