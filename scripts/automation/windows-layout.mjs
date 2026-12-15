import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export function verifyLayout(dir) {
  for (const file of [
    'Homun.exe', 'resources/app.asar', 'resources/vendor/engramma/index.js',
    'resources/vendor/engramma/engramma.win32-x64-msvc.node',
    'resources/vendor/web-tree-sitter.wasm', 'resources/vendor/tree-sitter-bash.wasm'
  ]) {
    const stat = lstatSync(join(dir, file))
    if (!stat.isFile() || !stat.size) throw Error('Invalid Windows file: ' + file)
  }
  for (const path of ['Library/LaunchAgents', 'resources/app-update.yml']) {
    if (existsSync(join(dir, path))) throw Error('Unexpected in isolated Windows preview: ' + path)
  }
  for (const file of readdirSync(join(dir, 'resources/vendor'), { recursive: true })) {
    if (/\.dylib$|\.darwin-[^.]+\.node$/i.test(file)) throw Error('Unexpected Mac binary: ' + file)
  }
}
