// The builder of the Apple CLI is one per Mac: Homun removes only its own, and never during someone else's build.
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }))
vi.mock('../../store/db', () => ({ getSetting: (k: string, d: unknown) => h.settings[k] ?? d, setSetting: (k: string, v: unknown) => { h.settings[k] = v } }))
const { watchBuilder, buildRunningIn, setBuilderPsForTests } = await import('../builder-cleanup')

type Builder = { state: string; created: string } | null
const mac = { builder: null as Builder, calls: [] as string[], unreadable: false }
const run = async (argv: string[]): Promise<{ stdout: string; stderr: string; exitCode: number; signal: null }> => {
  const box = { configuration: { id: 'x-box', labels: {} }, id: 'x-box', status: { state: 'stopped' } }
  const b = mac.builder && { configuration: { id: 'buildkit', creationDate: mac.builder.created, image: { reference: 'builder:1' }, labels: { 'com.apple.container.resource.role': 'builder' } }, id: 'buildkit', status: { state: mac.builder.state } }
  if (argv[0] !== 'ls') mac.calls.push(argv.join(' '))
  if (argv[1] === 'delete' && argv[0] === 'builder') mac.builder = null
  if (argv[1] === 'stop') mac.builder!.state = 'stopped'
  return { stdout: mac.unreadable ? 'x' : JSON.stringify(b ? [box, b] : [box]), stderr: '', exitCode: 0, signal: null }
}
/** One build: it turns the builder on, or makes it. */
const build = async (ok: boolean, created = 'today'): Promise<string[]> => {
  mac.calls = []
  const w = await watchBuilder(run)
  mac.builder = { state: 'running', created: mac.builder?.created ?? created }
  await w.started(); await w.ended(ok)
  return mac.calls
}
const REMOVED = ['builder delete --force', 'image delete builder:1']

beforeEach(() => { h.settings = {}; Object.assign(mac, { builder: null, unreadable: false }); setBuilderPsForTests(async () => '/usr/local/bin/container ls\n') })

it('the builder Homun had made goes away with its image once the build is done', async () => {
  expect(await build(true)).toEqual(REMOVED)
})

it('after a failed build it is only turned off, and the next good one removes it', async () => {
  expect(await build(false)).toEqual(['builder stop'])
  expect(await build(true)).toEqual(REMOVED)
})

it('Homun closed halfway through a build still knows its own builder the next time', async () => {
  const w = await watchBuilder(run)
  mac.builder = { state: 'running', created: 'today' }
  await w.started()
  expect(await build(true)).toEqual(REMOVED)
})

it('a builder that was there before is put back as it was, never removed', async () => {
  mac.builder = { state: 'stopped', created: 'last month' }
  expect(await build(true)).toEqual(['builder stop'])
  mac.builder = { state: 'running', created: 'last month' }
  expect(await build(true)).toEqual([])
})

it('a builder made again by someone else is not taken for the one of Homun', async () => {
  await build(false)
  mac.builder = { state: 'stopped', created: 'tomorrow' }
  expect(await build(true)).toEqual(['builder stop'])
})

it.each([['another build is running', async () => '/usr/local/bin/container build -t other .'], ['the running programs cannot be read', async () => null]])('nothing is touched when %s', async (_n, ps) => {
  setBuilderPsForTests(ps)
  expect(await build(true)).toEqual([])
})

it('nothing is touched when the list of computers cannot be read', async () => {
  mac.unreadable = true
  expect(await build(true)).toEqual([])
})

it('recognises a build among the running programs', () => {
  expect(['container build .', '/usr/local/bin/container --debug build -t a .'].map(buildRunningIn)).toEqual([true, true])
  expect(['/usr/local/bin/container ls', 'npm run build', '/opt/container/x build'].map(buildRunningIn)).toEqual([false, false, false])
})
