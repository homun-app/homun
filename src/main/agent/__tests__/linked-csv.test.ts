import { expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { folderBoundary, isUnder } from '../folder-boundary'
import { extractDocument } from '../file-extract'
import { readMacFile } from '../file-read'

it('reads a CSV only inside the linked directory and keeps protected paths closed', async () => {
  const temp = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-linked-csv-'))
  try {
    const home = realpathSync.native(temp)
    const folder = join(home, 'Dati condivisi')
    const dataDir = join(folder, 'profile')
    const sibling = folder + ' 2'
    for (const dir of [folder, dataDir, sibling]) mkdirSync(dir)
    const ctx = { home, dataDir, realpath: (path: string) => realpathSync.native(path) }
    const csv = 'SKU,EUR\nA,106.00\n'
    const allowed = join(folder, 'listino.csv')
    const refused = [join(sibling, 'listino.csv'), join(folder, '.env.test'), join(dataDir, 'private.csv')]
    for (const file of [allowed, ...refused]) writeFileSync(file, csv)
    const read = (percorso: string, folders: string[]) => readMacFile('fixture', { percorso }, { ctx, folders, extract: extractDocument })
    expect(isUnder(allowed, folder)).toBe(true)
    expect(isUnder(refused[0]!, folder)).toBe(false)
    expect(folderBoundary(parse(folder).root, ctx).ok).toBe(false)
    expect(folderBoundary(folder + (process.platform === 'win32' ? '\\..\\' : '/../') + 'x', ctx).ok).toBe(false)
    if (process.platform === 'win32') {
      expect(folderBoundary(join(home, 'AppData', 'Local'), ctx).ok).toBe(false)
      expect(folderBoundary('//invalid/share', { ...ctx, realpath: () => { throw Error('unexpected network resolution') } }))
        .toMatchObject({ ok: false, reason: 'protected-root' })
    }
    const result = await read(allowed, [folder])
    expect(result.ok, result.output).toBe(true)
    expect(result.output).toContain('A,106.00')
    expect((await read(allowed, [])).ok).toBe(false)
    for (const file of refused) expect((await read(file, [folder])).ok).toBe(false)
  } finally { rmSync(temp, { recursive: true, force: true }) }
})
