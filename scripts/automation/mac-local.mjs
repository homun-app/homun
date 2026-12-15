// An explicit maintainer attestation, never a self-hosted runner for PR code.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const repo = 'homun-app/homun'
const read = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })

export function context(base) {
  if (!/^[0-9a-f]{40}$/.test(base)) throw Error('Invalid base SHA')
  return 'homun/local-mac/' + base
}

export function assertSnapshot(head, expected, changes) {
  if (!/^[0-9a-f]{40}$/.test(head) || head !== expected || changes) throw Error('Expected the same clean Git checkout throughout the check')
}

function verify() {
  const args = process.argv.slice(2)
  if (args.length && args.join(' ') !== '--publish') throw Error('Usage: npm run check:mac [-- --publish]')
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('Apple Silicon Mac required')
  const head = read('git', 'rev-parse', 'HEAD')
  const clean = () => assertSnapshot(read('git', 'rev-parse', 'HEAD'), head,
    read('git', 'status', '--porcelain', '--untracked-files=normal'))
  const publish = args.includes('--publish')
  if (publish) clean()
  const main = () => read('gh', 'api', 'repos/' + repo + '/branches/main', '--jq', '.commit.sha')
  const base = publish ? main() : null
  const key = publish ? context(base) : null
  if (publish) {
    run('git', 'merge-base', '--is-ancestor', base, head)
    if (read('gh', 'api', 'repos/' + repo + '/commits/' + head, '--jq', '.sha') !== head) throw Error('Push the tested commit first')
  }
  const output = mkdtempSync(join(tmpdir(), 'homun-unsigned-'))
  try {
    run('node', 'scripts/fetch-llama.mjs')
    run('node', '--test', 'scripts/automation/mac-local.test.mjs')
    run('node', 'scripts/fatto.mjs')
    process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
    run('node_modules/.bin/electron-builder', '--mac', '--publish', 'never', '-c.mac.identity=null', '-c.directories.output=' + output)
    run('node', 'scripts/verify-release.mjs', join(output, 'mac-arm64', 'Homun.app'), '--expected-arch', 'arm64',
      '--expected-version', JSON.parse(readFileSync('package.json', 'utf8')).version)
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
  if (!publish) return console.log('Local working tree verified. No GitHub status sent.')
  clean()
  console.log('Verified', head, key)
  if (main() !== base) throw Error('main changed during verification')
  run('gh', 'api', '--method', 'POST', 'repos/' + repo + '/statuses/' + head,
    '-f', 'state=success', '-f', 'context=' + key,
    '-f', 'description=Local Mac arm64: full checks, gallery and unsigned package verified', '--silent')
}
if (import.meta.main) verify()
