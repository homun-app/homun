// Manual desktop replay. Run serially on a disposable copy with HOMUN_REPLAY=current.
// For the historical control use HOMUN_REPLAY=legacy and substitute only
// src/main/agent/browser-guard.ts from 1cd501994 in that copy.
import { expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { refInfo, browserActionRisk } from '../../src/main/agent/browser-guard'

it.runIf(process.env.HOMUN_REPLAY)('replays a replaced export control in Chromium', async () => {
  const base = process.env.SANDBOT_TEST_TMP_BASE
  if (!base) throw Error('Disposable directory required')
  const profile = mkdtempSync(join(base, 'replay-'))
  const child = spawn(createRequire(import.meta.url)('electron'), ['scripts/browser-replay.cjs'], {
    env: { ...process.env, SANDBOT_TEST_TMP_BASE: profile },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  })
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15000)
  const exited = once(child, 'exit')
  const receive = () => Promise.race([once(child, 'message').then(([data]) => data),
    exited.then(() => { throw Error('Replay closed early') })])
  const step = (command: { replace?: boolean; click?: string }) => {
    const response = receive()
    child.send(command)
    return response
  }
  try {
    expect(await receive()).toBe('ready')
    const first = await step({})
    expect(refInfo(first.snapshot, 'e1')?.name).toBe('Export CSV')
    const replaced = await step({ replace: true })
    const risk = (snapshot: string, ref: string) =>
      browserActionRisk('browser_click', { ref }, refInfo(snapshot, ref)).kind
    const stale = risk(replaced.snapshot, 'e1')
    expect(stale).toBe(process.env.HOMUN_REPLAY === 'legacy' ? 'ask' : 'refresh')
    const fresh = await step({})
    expect(fresh.receipts).toEqual([])
    expect(risk(fresh.snapshot, 'e3')).toBe('ask')
    expect((await step({})).receipts).toEqual([])
    const target = fresh.snapshot.match(/button "Export CSV" \[ref=(\w+)\]/)?.[1]
    expect(target).toBe('e2')
    expect(risk(fresh.snapshot, target!)).toBe('free')
    const result = await step({ click: target })
    expect(result.receipts).toEqual(['sku,qty\nA,2\n'])
    console.info({ stale, receipts: result.receipts.length })
  } finally {
    if (child.connected) child.send('quit')
    await exited
    clearTimeout(timeout)
    rmSync(profile, { recursive: true, force: true })
  }
}, 20000)
