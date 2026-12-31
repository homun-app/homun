import { captureRecovery } from './windows-recovery.mjs'
// Disposable NSIS trial only. The two builds share the source revision and
// schema. This exercises an installer replacement, not a signed update feed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function captureChat(entries) {
  const turns = entries.filter(e => (e.kind === 'message' && e.role === 'user') ||
    (e.kind === 'send-message' && e.role === 'assistant' && e.meta?.final === true))
  assert.ok(turns.filter(e => e.role === 'user').length >= 2, 'Missing synthetic user turns')
  assert.ok(turns.filter(e => e.role === 'assistant').length >= 2, 'Missing synthetic final replies')
  return JSON.stringify(turns.map(({ id, role, content }) => [id, role, content]))
}

export function previewArgs(target, runnerTemp) {
  assert.ok(runnerTemp && target === join(runnerTemp, 'Homun Preview'))
  assert.ok(!/["\r\n]/.test(target))
  // NSIS requires the unquoted install directory as the last argument.
  return ['/S', '/currentuser', '/D=' + target]
}

export function replacePreview(target, profile) {
  assert.equal(process.platform, 'win32')
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.GITHUB_REF, 'refs/heads/fabio/windows-preview-release')
  assert.ok(['push', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME))
  const args = previewArgs(target, process.env.RUNNER_TEMP)
  assert.ok(existsSync(join(target, 'Homun.exe')))
  assert.ok(existsSync(join(profile, 'data', 'sandbot.db')))
  for (const file of ['daemon.lock', 'daemon.json']) assert.ok(!existsSync(join(profile, 'data', file)))
  const installer = resolve('dist-upgrade/Homun-preview-x64.exe')
  const run = spawnSync(installer, args, { windowsVerbatimArguments:true, timeout:120000, stdio:'ignore' })
  if (run.error) throw run.error
  assert.equal(run.status, 0, 'Preview upgrade failed')
}

// Keep the comparison in memory. A partial page could hide a lost note.
export async function recoverySnapshot(session, agentId) {
  const id = JSON.stringify(agentId)
  const entries = await session.rpc(`getEntries(${id})`)
  const page = await session.rpc(`memoryList(${id}, { owner: 'bot' })`)
  assert.ok(page?.more === false, 'Incomplete memory list')
  const folders = await session.rpc(`listAgentFolders(${id})`)
  return captureRecovery(entries, page.notes, folders)
}

// A cold launch after replacement is read-only with respect to the installer.
// Never retry NSIS when launch or verification fails.
export async function verifyPreview({ version, digest, snapshot, launch }) {
  assert.ok(version && digest, 'Missing recovery checkpoint')
  const session = await launch()
  assert.equal((await session.rpc('updaterStatus()')).current, version)
  assert.ok(await snapshot(session) === digest, 'Preview data changed after restart')
  return session
}

// Simulate stopping before the installer starts, then retry. Do not kill
// NSIS mid-write. Verify both the first and the next cold launch.
export async function resumePreview({ from, to, digest, snapshot, launch, shutdown, replace }) {
  assert.ok(from && to && from !== to)
  const recover = version => verifyPreview({ version, digest, snapshot, launch })
  await shutdown(await recover(from))
  await replace()
  await shutdown(await recover(to))
  return recover(to)
}
