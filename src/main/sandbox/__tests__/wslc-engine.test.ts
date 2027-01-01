// The Linux containers of Windows. What the command line accepts and the shape of its answers come from the source
// of microsoft/WSL at tag 3.0.5: there is no Windows here to ask.
import { expect, it, vi } from 'vitest'

vi.mock('../../store/db', () => ({ getSetting: (_: string, fallback: unknown) => fallback, dataDir: () => '/tmp/x' }))

const { dockerEngine, wslcEngine, selectBoxEngine, wslcState } = await import('../engine')
const { wslcArgv, wslcVersionOk, wslcCliPath, wslInstallCommand, WSLC_PID1_SH } = await import('../wslc-engine')
const { DEFAULT_BOX_LIMITS, dockerBoxCreateArgv, PLUGINS_MOUNT, BROWSER_MOUNT } = await import('../docker-argv')

const argv = wslcEngine.argv
const reads = wslcEngine.reads!
const special: Record<string, unknown[]> = {
  boxCreate: ['box', 'box', 'bridge', DEFAULT_BOX_LIMITS, 'img'],
  exec: ['box', 'echo hi', { workdir: '/box', env: { HOME: '/h', SANDBOT_SECRET_K: 'v' } }],
  execBackground: ['box', 'build', { workdir: '/w' }, { log: '/l', exit: '/e', pid: '/p' }],
  killGroup: ['box', 42, 'KILL', '1001:1001'],
  stdioMcp: [{ workdir: '/w', command: 'npx', args: ['-y', 'x@1'], envKeys: ['K'] }],
  browserMcp: ['agent', 8085],
  pluginCp: ['C:\\plugins\\a', 'helper', '/plugins/a'],
  xdotool: [':0', '/x', ['mousemove', '1', '2']],
  removeVolumes: [['v']]
}
const all = (): Array<[string, string[]]> => Object.entries(argv)
  .filter(([name, build]) => build && name !== 'pruneSafe' && name !== 'df')
  .map(([name, build]) => [name, (build as (...a: unknown[]) => string[])(...special[name] ?? ['/plugins/a', 'b', 'c', 'd'])])

it('every process of the box starts without the right to gain privileges', () => {
  for (const [name, a] of all()) {
    if (a[0] === 'exec') expect(a.join(' '), name).toMatch(/ setpriv --no-new-privs -- /)
    expect(a.join(' '), name).not.toContain('{{')
  }
  expect(argv.exec('box', 'id', {})).toEqual(['exec', '-i', '-w', '/box', 'box', 'setpriv', '--no-new-privs', '--', 'sh', '-c', 'id'])
})

it('the box keeps the limits of Docker, in the words of this engine', () => {
  const made = argv.boxCreate('box', 'vol', 'none', { memory: '2g', cpus: 1, pids: 512 }, 'img')
  const text = made.join(' ')
  for (const part of ['--user 1000:1000', '--cap-drop ALL', '--ulimit nproc=512:512', '--memory 2g', '--cpus 1', '--network none', `:${PLUGINS_MOUNT}:ro`]) expect(text).toContain(part)
  expect(text).not.toMatch(/nocopy|--init|--pids-limit|--security-opt/)
  expect(made.slice(made.indexOf('img'))).toEqual(['img', 'setpriv', '--no-new-privs', '--', 'sh', '-c', WSLC_PID1_SH])
})

it('translating twice changes nothing, and an option without an equivalent is refused', () => {
  const once = wslcArgv(dockerBoxCreateArgv('box', 'vol', 'bridge', DEFAULT_BOX_LIMITS, 'img'))
  expect(wslcArgv(once)).toEqual(once)
  for (const [, a] of all()) expect(wslcArgv(a)).toEqual(a)
  expect(() => wslcArgv(['run', '--read-only-paths', 'x', 'img'])).toThrow('no equivalent')
  // what a bot writes is never an option
  expect(wslcArgv(['exec', 'box', 'echo', '--init', '--pids-limit', '5']).slice(-4)).toEqual(['echo', '--init', '--pids-limit', '5'])
})

it('a command in the background does not hold who starts it, and keeps the protections', () => {
  const argv = wslcArgv(['exec', '-d', '-w', '/box', 'box', 'sleep', '9'])
  expect(argv).toEqual(['exec', '-w', '/box', 'box', 'setpriv', '--no-new-privs', '--', 'sh', '-c', expect.stringContaining('&'), 'sh', 'sleep', '9'])
  expect(wslcArgv(argv)).toEqual(argv)
})

it('a plugin is copied into the folder that holds it, and never under another name', () => {
  const argv = wslcArgv(['cp', 'C:\\data\\plugins\\one\\abc', 'helper:/p/market/one/abc'])
  expect(argv).toEqual(['cp', 'C:\\data\\plugins\\one\\abc', 'helper:/p/market/one/'])
  expect(wslcArgv(argv)).toEqual(argv)
  expect(() => wslcArgv(['cp', 'C:\\data\\x', 'helper:/p/y'])).toThrow('name')
})

it('the browser reaches its proxy by the name that Windows gives to the PC', () => {
  expect(argv.browserMcp('agent', 8085)).toContain('http://host.wslc.internal:8085')
  expect(dockerEngine.argv.browserMcp('agent', 8085)).toContain('http://host.docker.internal:8085')
})

it('reads the lists and the facts of the box', () => {
  const ps = '{"Names":"other","State":"running"}\r\n{"Names":"box","State":"exited"}\r\n'
  expect(reads.psExists(ps, 'box')).toBe(true)
  expect(reads.psExists(ps, 'bo')).toBe(false)
  expect(reads.boxState!(ps, 'box')).toBe('stopped')
  expect(reads.boxState!(ps, 'other')).toBe('running')
  expect(reads.boxState!('', 'box')).toBe('missing')
  expect(reads.boxState!('not json', 'box')).toBe('unknown')
  expect(reads.volumeNames('{"Name":"a"}\n{"Name":"b"}\n')).toEqual(['a', 'b'])
  expect(reads.imageSizeBytes('[{"Size":42}]')).toBe(42)

  const box = (over: object = {}) => JSON.stringify([{
    Config: { Image: 'sandbot-box:new', Cmd: ['setpriv', '--no-new-privs', '--', 'sh', '-c', WSLC_PID1_SH] },
    HostConfig: { NetworkMode: 'bridge' },
    Mounts: [{ Destination: PLUGINS_MOUNT, ReadWrite: false }, { Destination: BROWSER_MOUNT, ReadWrite: true }],
    ...over
  }])
  const opts = { expectedImage: 'sandbot-box:new', imageKnown: true, networkName: 'bridge' }
  expect(reads.boxFacts(box(), opts)).toEqual({ initOk: true, imageOk: true, staleImage: null, pluginsMountOk: true, browserMountOk: true, networkOk: true })
  expect(reads.boxFacts(box({ Mounts: [{ Destination: PLUGINS_MOUNT, ReadWrite: true }] }), opts)).toMatchObject({ pluginsMountOk: false, browserMountOk: false })
  expect(reads.boxFacts(box(), { ...opts, networkName: 'none' })).toMatchObject({ networkOk: false })
  expect(reads.boxFacts(box({ HostConfig: {} }), { ...opts, networkName: 'none' })).toMatchObject({ networkOk: false })
  expect(reads.boxFacts(box({ HostConfig: {} }), opts)).toMatchObject({ networkOk: undefined })
  expect(reads.boxFacts(box({ Config: { Image: 'sandbot-box:old', Cmd: ['sleep', 'infinity'] } }), opts)).toMatchObject({ initOk: false, imageOk: false, staleImage: 'sandbot-box:old' })
  expect(reads.boxFacts('nothing', opts)).toBeNull()
})

it('a volume already made by another start is not an error', async () => {
  const calls: string[] = []
  const run = (names: string[][]) => async (a: string[]) => {
    calls.push(a.join(' '))
    return a[1] === 'ls' ? { stdout: names.shift()!.map((Name) => JSON.stringify({ Name })).join('\n'), stderr: '', exitCode: 0 } : { stdout: '', stderr: 'exists', exitCode: 1 }
  }
  await wslcEngine.ensureVolume!(run([['v']]), 'v')
  expect(calls).toHaveLength(1)
  await wslcEngine.ensureVolume!(run([[], ['v']]), 'v')
  await expect(wslcEngine.ensureVolume!(run([[], []]), 'v')).rejects.toThrow('exists')
})

it('chosen on Windows 11 when it answers, then Docker, then nothing', () => {
  const pc = { platform: 'win32', arch: 'x64', macOsMajor: 0, containerInstalled: false, containerServiceRunning: false, containerKernelOk: false, dockerInstalled: true, dockerResponds: true, windowsBuild: 22_631, wslcInstalled: true }
  expect(selectBoxEngine('auto', pc)).toBe('wslc')
  expect(selectBoxEngine('docker', pc)).toBe('docker')
  expect(selectBoxEngine('auto', { ...pc, wslcInstalled: false })).toBe('docker')
  expect(selectBoxEngine('wslc', { ...pc, wslcInstalled: false })).toBeNull()
  expect(selectBoxEngine('auto', { ...pc, wslcInstalled: false, dockerResponds: false })).toBeNull()
  expect(wslcState({ ...pc, windowsBuild: 19_045 })).toBe('unsupported')
  expect(wslcState({ ...pc, platform: 'darwin' })).toBe('unsupported')
})

it('found only where Microsoft installs it, from the first version that is not a preview', () => {
  expect(wslcCliPath({ ProgramFiles: 'D:\\Programs', PATH: 'C:\\evil' })).toBe('D:\\Programs\\WSL\\wslc.exe')
  expect(wslInstallCommand({}, () => false)).toEqual({ file: 'C:\\Windows\\System32\\wsl.exe', argv: ['--install', '--no-distribution'] })
  expect(wslInstallCommand({}, (path) => path === 'C:\\Program Files\\WSL\\wsl.exe').argv).toEqual(['--update'])
  const version = (v: string) => JSON.stringify({ Client: { Version: v } })
  expect(['3.0.1.0', '3.0.5.0', '3.1.0', '4.0.0'].every((v) => wslcVersionOk(version(v)))).toBe(true)
  expect(['3.0.0.0', '2.9.9', ''].some((v) => wslcVersionOk(version(v)))).toBe(false)
  expect(wslcVersionOk('wslc 3.0.5')).toBe(false)
})
