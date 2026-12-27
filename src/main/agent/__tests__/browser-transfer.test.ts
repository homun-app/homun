import { beforeEach, describe, expect, it, vi } from 'vitest'

// The computer as a table of files: only the commands of the transfer exist here.
const h = vi.hoisted(() => ({ files: new Map<string, Buffer>(), short: false, taken: false }))
const ok = (stdout = '') => ({ exitCode: 0, stdout, stderr: '', trimmed: false })
const no = { exitCode: 1, stdout: '', stderr: '', trimmed: false }
vi.mock('../../sandbox', () => ({
  boxOwnerOf: (id: string) => id,
  runDockerRaw: async () => ok(),
  runDockerArgv: async ([verb, path]: [string, string], opts: { input?: string; wholeStdout?: number }) => {
    const file = h.files.get(path)
    // Like the real one: a name taken in the meantime is not written over
    if (verb === 'write' && h.taken) { h.files.set(path, Buffer.from('theirs')); h.taken = false; return no }
    if (verb === 'write' || verb === 'put') { h.files.set(path, Buffer.from(opts.input ?? '', 'base64')); return ok() }
    if (verb === 'rm') { h.files.delete(path); return ok() }
    if (!file) return no
    if (verb === 'read') return ok((h.short ? file.subarray(1) : file).toString('base64').slice(0, opts.wholeStdout ?? 2_000_000))
    return ok(verb === 'stat' ? String(file.length) : '')
  }
}))
const verb = (name: string) => (_c: string, ...rest: string[]) => [name, rest.at(-1)!]
vi.mock('../../sandbox/engine', () => ({ requireBoxEngine: () => ({ argv: {
  browserStatSize: verb('stat'), browserReadB64: verb('read'), browserWriteB64: verb('write'), browserPutB64: verb('put'),
  browserRmFile: verb('rm'), browserRmDir: verb('rm'), testPath: verb('test')
} }) }))
const noted = vi.hoisted(() => [] as string[])
vi.mock('../external-files', () => ({ noteExternalFiles: (names: string[]) => { noted.push(...names) } }))
vi.mock('../computer-files', () => ({
  WHOLE_FILE_B64: 36_000_000,
  resolveBoxPath: async (_a: string, path: string) => path.startsWith('/box/') ? { ok: true, rel: path.trim() } : { ok: false, error: 'show_images paths must be in the computer' },
  readBoxFile: async (rel: string, max: number) => { const f = h.files.get(rel); return !f ? null : f.length > max ? 'too-large' : Buffer.from(f) }
}))

const { BROWSER_FILE_MAX_BYTES, prepareUpload, stageUpload, takeDownload } = await import('../browser-transfer')
const { boxHomePath, browserStateDir } = await import('../../sandbox/docker-argv')
const from = (name: string) => `${browserStateDir('bot')}/output/${name}`
const saved = (name: string) => `${boxHomePath('bot')}/Downloads/${name}`

beforeEach(() => { h.files.clear(); h.short = false })

describe('files from a site', () => {
  it('moves a finished download whole, next to a file with the same name, never over it', async () => {
    h.files.set(saved('listino.pdf'), Buffer.from('mine'))
    h.files.set(from('a'), Buffer.from([0, 255, 10])).set(from('b'), Buffer.from('second'))
    const done = await Promise.all(['a', 'b'].map((n) => takeDownload('bot', { name: 'listino.pdf', path: `output/${n}`, done: true })))
    expect(done.map((d) => d.ok && d.path)).toEqual([saved('listino (2).pdf'), saved('listino (3).pdf')])
    expect(h.files.get(saved('listino.pdf'))!.toString()).toBe('mine')
    expect(h.files.get(saved('listino (2).pdf'))).toEqual(Buffer.from([0, 255, 10]))
    expect(h.files.has(from('a'))).toBe(false)
    expect(noted).toEqual(['listino (2).pdf', 'listino (3).pdf'])
  })

  it('moves a file of many megabytes whole, and goes to the next number when the name is taken meanwhile', async () => {
    const big = Buffer.alloc(6_000_000, 7)
    h.files.set(from('a'), big); h.taken = true
    expect(await takeDownload('bot', { name: 'foto.zip', path: 'output/a', done: true })).toMatchObject({ ok: true, path: saved('foto (2).zip'), size: big.length })
    expect(h.files.get(saved('foto (2).zip'))!.equals(big)).toBe(true)
    expect(h.files.get(saved('foto.zip'))!.toString()).toBe('theirs')
  })

  it.each([
    ['outside the download folder', { name: 'x.pdf', path: '../other/output/x.pdf' }],
    ['a program', { name: 'fattura.pdf.command', path: 'output/x' }],
    ['a file that is gone', { name: 'x.pdf', path: 'output/none' }]
  ])('keeps nothing of %s', async (_why, file) => {
    h.files.set(from('x'), Buffer.from('x'))
    expect(await takeDownload('bot', { ...file, done: true })).toMatchObject({ ok: false })
    expect([...h.files.keys()].filter((k) => k.includes('/Downloads/'))).toEqual([])
  })

  it('a file read only in part is not called downloaded', async () => {
    h.short = true
    h.files.set(from('x'), Buffer.from('whole'))
    expect(await takeDownload('bot', { name: 'x.pdf', path: 'output/x', done: true })).toMatchObject({ ok: false, error: expect.stringContaining('whole') })
    expect(h.files.has(from('x'))).toBe(true)
  })

  it('a file above the limit is refused both ways', async () => {
    h.files.set(from('big'), Buffer.alloc(BROWSER_FILE_MAX_BYTES + 1)).set('/box/big', Buffer.alloc(BROWSER_FILE_MAX_BYTES + 1))
    expect(await takeDownload('bot', { name: 'big.zip', path: 'output/big', done: true })).toMatchObject({ ok: false })
    expect(await prepareUpload('bot', '/box/big')).toMatchObject({ ok: false })
  })
})

describe('a file for a site', () => {
  it('leaves as it was when prepared, and only from the computer', async () => {
    h.files.set('/box/cv.pdf', Buffer.from('as shown'))
    const p = await prepareUpload('bot', '/box/cv.pdf')
    h.files.set('/box/cv.pdf', Buffer.from('changed later'))
    if (!p.ok) throw new Error(p.error)
    expect(h.files.get(await stageUpload('bot', p.file))!.toString()).toBe('as shown')
    // The real path drops the space at the end: the card names the file that was read
    expect(await prepareUpload('bot', '/box/cv.pdf ')).toMatchObject({ file: { name: 'cv.pdf', path: '/box/cv.pdf' } })
    expect(await prepareUpload('bot', '/etc/passwd')).toMatchObject({ ok: false })
    expect(await prepareUpload('bot', '/box/none')).toMatchObject({ ok: false })
  })
})
