// On Windows node:path speaks C:\…, while the files of the bots live on the Linux disk of the container.
import { expect, it, vi } from 'vitest'

vi.mock('node:path', async (original) => {
  const path = await original<typeof import('node:path')>()
  return { ...path.win32, posix: path.posix, win32: path.win32, default: path.win32 }
})

const { resolveBoxPath } = await import('../box-paths')
const { boxImageTag } = await import('../docker-argv')

const same = (p: string): string => p
const inBox = (path: string) => resolveBoxPath(path, '/box', '/box/home/a', same)

it('a path in the container stays a Linux path, with the same borders', () => {
  expect(inBox('notes/a.md').abs).toBe('/box/home/a/notes/a.md')
  expect(inBox('/workspace/r.md').abs).toBe('/box/workspace/r.md')
  expect(inBox('/box/home/b/x').abs).toBe('/box/home/b/x')
  for (const out of ['../../../etc/passwd', '/etc/passwd', '/workspace/../../etc/passwd', '/boxes/x']) expect(inBox(out).ok).toBe(false)
})

it('what the gate allows as the own folder of the bot is never another place in the container', () => {
  const root = 'C:\\Users\\test\\box'
  const own = (path: string) => {
    const r = resolveBoxPath(path, root, `${root}\\home\\a`, same)
    return r.ok && r.abs!.startsWith(`${root}\\home\\a\\`)
  }
  const tricky = ['p\\q/../../b/f', 'C:/../../../Users/test/box/home/a/f', 'C:x/../f', '\\..\\f', 'p\\..\\f']
  expect(own(tricky[0]!)).toBe(true)
  for (const path of [...tricky, 'x/../f', './f', 'x//y']) {
    const there = inBox(path)
    if (own(path) && there.ok) expect(there.abs, path).toMatch(/^\/box\/home\/a\//)
  }
  for (const path of tricky) expect(inBox(path).ok, path).toBe(false)
})

it('a folder of Windows keeps the rules of Windows', () => {
  const root = 'C:\\Users\\test\\Homun\\box'
  const at = (path: string) => resolveBoxPath(path, root, `${root}\\home\\a`, same)
  expect(at('notes/a.md').abs).toBe(`${root}\\home\\a\\notes\\a.md`)
  expect(at('/workspace/r.md').abs).toBe(`${root}\\workspace\\r.md`)
  for (const out of ['..\\..\\..\\secret', 'C:\\Windows\\win.ini', 'D:\\x']) expect(at(out).ok).toBe(false)
})

it('the line endings of a Windows checkout do not make another image', () => {
  expect(boxImageTag('FROM a\r\nRUN b\r\n')).toBe(boxImageTag('FROM a\nRUN b\n'))
})
