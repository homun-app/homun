import { expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ linked: [] as string[], error: '' }))
vi.mock('../../sandbox', () => ({ listDirectoryInBox: async () => { throw new Error(h.error) } }))
vi.mock('../linked-folders', () => ({ linkedFolderPaths: () => h.linked }))

const { listDirectoryTool } = await import('../tools/files')
const list = (): Promise<unknown> => listDirectoryTool('a', 'list-directory', { path: '/workspace/Listini' }, {} as never)
const MISSING = "ENOENT: no such file or directory, scandir '/x'"

it.each([MISSING, 'ls: /workspace/Listini: No such file or directory'])('a missing folder names the linked one and how to open it: %s', async (error) => {
  Object.assign(h, { linked: ['/Users/test/Listini'], error })
  await expect(list()).rejects.toThrow(/does not exist on the bot's computer.*\/Users\/test\/Listini.*cerca_file\(\{"query":"\*","cartella":"\/Users\/test\/Listini"\}\)/)
})

it('a path outside the box names the linked folder too', async () => {
  Object.assign(h, { linked: ['/Users/test/Listini'], error: 'the path "/Listini" leaves the shared box: use a path relative to your home or inside /workspace' })
  await expect(list()).rejects.toThrow(/outside the shared folders of the bot's computer.*cerca_file\(/)
})

it.each([['no folder is linked', [], MISSING], ['the reason is another', ['/Users/test/Listini'], 'EACCES: permission denied']] as const)('the error stays as it was when %s', async (_n, linked, error) => {
  Object.assign(h, { linked: [...linked], error })
  await expect(list()).rejects.toThrow(error)
})
