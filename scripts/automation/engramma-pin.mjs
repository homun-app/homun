// The engine revision every build must use, read from the reviewed lock in the
// repository. Staging replaces that file on disk, so the committed copy decides.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const LOCK = 'vendor/engramma/engramma.lock.json'

export function parsePin(text) {
  const { version, commit } = JSON.parse(text)
  assert.match(version ?? '', /^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/, 'Invalid engine version')
  assert.match(commit ?? '', /^[0-9a-f]{40}$/, 'Invalid engine commit')
  return { version, commit }
}

export const engrammaPin = (cwd = process.cwd()) =>
  parsePin(execFileSync('git', ['show', 'HEAD:' + LOCK], { cwd, encoding: 'utf8' }))

// "name=value" lines, the format of GITHUB_OUTPUT.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { version, commit } = engrammaPin()
  console.log(`version=${version}\ncommit=${commit}`)
}
