// A trigger on new mail puts what the person wrote in the right argument only if it knows the
// names of the arguments: without them the filter was dropped and every mail started the routine.
import { afterAll, beforeAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

const { setDataDir, dataDir, db } = await import('../../store/db')
const mcp = await import('../index')

beforeAll(() => { setDataDir(mkdtempSync(join(TEST_TMP_BASE, 'sandbot-tool-inputs-'))); db() })
afterAll(() => { mcp.disconnectServer('srv'); rmSync(dataDir(), { recursive: true, force: true }) })

it('lists the names of the arguments of a tool, and nothing else of its schema', async () => {
  mcp.saveServers([{ id: 'srv', name: 'Weather', transport: 'stdio', command: process.execPath, args: [resolve('test-mcp/weather.mjs')], enabled: true, target: 'mac' } as never])
  const [tool] = await mcp.toolsOfServer('srv')
  expect(tool!.inputNames).toEqual(['city'])
  // a server added by hand is not believed when it says «read only»
  expect(tool!.declaredMode).toBeNull()
  expect(JSON.stringify(tool)).not.toContain('Nome della città')
})
