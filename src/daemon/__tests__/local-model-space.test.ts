import { expect, it, vi } from 'vitest'
import { dataDir } from '../../main/store/db'
import { localModelFacts } from '../local-model'

const disk = vi.hoisted(() => ({ free: 1024, dir: '' }))
vi.mock('node:fs', async (original) => {
  const readSpace = (dir: string) => {
    disk.dir = dir
    return { bsize: 1, bavail: disk.free }
  }
  return {
    ...await original<typeof import('node:fs')>(),
    statfs: (dir: string, callback: (error: null, result: ReturnType<typeof readSpace>) => void) =>
      callback(null, readSpace(dir)),
    statfsSync: readSpace
  }
})

it('rechecks space on the data volume when retrying the built-in model', () => {
  expect(localModelFacts().freeDiskBytes).toBe(1024)
  disk.free = 32 * 1024 ** 3
  expect(localModelFacts().freeDiskBytes).toBe(disk.free)
  expect(disk.dir).toBe(dataDir())
  disk.free = 0
  expect(localModelFacts().freeDiskBytes).toBe(0)
})
