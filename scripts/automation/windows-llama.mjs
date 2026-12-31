// Stage only on the disposable runner. The model is a test fixture outside the installer.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Same release as scripts/llama-pin.json, enforced by windows-pin.test.mjs.
const TAG = 'b12061'
const out = join(process.env.RUNNER_TEMP, 'llama-x64')
mkdirSync(out)
async function download(url, hash, path) {
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) throw Error(url + ' returned ' + response.status)
  const data = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== hash) throw Error('Digest mismatch: ' + url)
  writeFileSync(path, data, { flag: 'wx' })
}
const archive = join(process.env.RUNNER_TEMP, 'llama-x64.zip')
await download(`https://github.com/ggml-org/llama.cpp/releases/download/${TAG}/llama-${TAG}-bin-win-cpu-x64.zip`,
  '89197d3092af043d6c6332d169240ae56a7273bc78f2342d2971808cda158559', archive)
const files = execFileSync('tar', ['-tf', archive], {encoding:'utf8'}).split(/\r?\n/)
  .filter(name => /^(?:llama-server\.exe|LICENSE-LLVM-OpenMP|(?:ggml[\w-]*|llama(?:-common|-server-impl)?|libomp|mtmd)\.dll)$/.test(name))
if (!files.includes('llama-server.exe')) throw Error('Missing Windows server')
execFileSync('tar', ['-xf', archive, '-C', out, ...files])
await download(`https://raw.githubusercontent.com/ggml-org/llama.cpp/${TAG}/LICENSE`,
  '94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d', join(out,'LICENSE'))
await download('https://huggingface.co/ggml-org/models/resolve/499bc8821c6b12b4e53c5bffcb21ec206f212d81/tinyllamas/stories260K.gguf',
  '270cba1bd5109f42d03350f60406024560464db173c0e387d91f0426d3bd256d', join(process.env.RUNNER_TEMP,'stories260K.gguf'))
console.log('Staged pinned Windows runtime', readdirSync(out))
