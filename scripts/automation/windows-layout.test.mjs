// Windows layout check for the Homun installer (verifyLayout in ./windows-layout.mjs).
//
// Every tree here is synthetic: plain text files with made-up names, no real archive,
// binary or execution. Each negative case starts from a complete layout and adds exactly
// one defect, so a failure always points at that single rule of the contract.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { baseTemporanea } from '../lib/base-temporanea.mjs'
import { verifyLayout } from './windows-layout.mjs'

const REQUIRED = [
  'Homun.exe',
  'resources/app.asar',
  'resources/vendor/engramma/index.js',
  'resources/vendor/engramma/engramma.win32-x64-msvc.node',
  'resources/vendor/web-tree-sitter.wasm',
  'resources/vendor/tree-sitter-bash.wasm',
  'resources/LICENSE.homun.txt', 'resources/THIRD_PARTY_NOTICES.md', 'resources/licenses/engramma/LICENSE',
  'resources/app.asar.unpacked/node_modules/@vscode/ripgrep-win32-x64/bin/rg.exe',
    ...['llama-server.exe', 'llama-server-impl.dll', 'llama.dll', 'llama-common.dll', 'ggml.dll',
      'ggml-base.dll', 'ggml-cpu-x64.dll', 'libomp.dll', 'mtmd.dll', 'LICENSE', 'LICENSE-LLVM-OpenMP']
      .map(file => 'resources/vendor/llama/' + file)
]

const CONTENT = 'synthetic placeholder, not a real binary\n'

const write = (dir, rel, content = CONTENT) => {
  const full = join(dir, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
}

/** Runs fn on a temporary directory holding a complete, valid layout; always removed in finally. */
const withLayout = (fn) => {
  const dir = mkdtempSync(join(baseTemporanea(), 'sandbot-windows-layout-'))
  try {
    for (const rel of REQUIRED) write(dir, rel)
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('verifyLayout: required files', () => {
  test('accepts a layout holding every required file with at least one byte', () => {
    withLayout((dir) => {
      assert.doesNotThrow(() => verifyLayout(dir))
    })
  })

  for (const rel of REQUIRED) {
    test(`throws when ${rel} is missing`, () => {
      withLayout((dir) => {
        rmSync(join(dir, rel))
        assert.throws(() => verifyLayout(dir), Error)
      })
    })

    test(`throws when ${rel} is empty`, () => {
      withLayout((dir) => {
        writeFileSync(join(dir, rel), '')
        assert.throws(() => verifyLayout(dir), Error)
      })
    })
  }
})

describe('verifyLayout: Library/LaunchAgents', () => {
  test('throws when Library/LaunchAgents exists as a directory', () => {
    withLayout((dir) => {
      mkdirSync(join(dir, 'Library', 'LaunchAgents'), { recursive: true })
      assert.throws(() => verifyLayout(dir), Error)
    })
  })

  test('throws when Library/LaunchAgents exists as a file', () => {
    withLayout((dir) => {
      write(dir, 'Library/LaunchAgents')
      assert.throws(() => verifyLayout(dir), Error)
    })
  })
})

describe('verifyLayout: macOS leftovers inside vendor', () => {
  // Every leftover is non-empty: the name alone is the defect, not the size.
  for (const [rel, label] of [
    ['resources/vendor/libtree-sitter.dylib', 'a .dylib at the top level of vendor'],
    ['resources/vendor/engramma/libengramma.dylib', 'a .dylib nested in vendor/engramma'],
    ['resources/vendor/engramma.darwin-arm64.node', 'a .darwin-arm64.node at the top level of vendor'],
    ['resources/vendor/engramma/engramma.darwin-arm64.node', 'a .darwin-arm64.node nested in vendor/engramma']
  ]) {
    test(`throws when vendor contains ${label}`, () => {
      withLayout((dir) => {
        write(dir, rel)
        assert.throws(() => verifyLayout(dir), Error)
      })
    })
  }
})

describe('verifyLayout: harmless extras', () => {
  test('accepts extra regular files and a Library/ folder without LaunchAgents', () => {
    withLayout((dir) => {
      write(dir, 'resources/vendor/engramma/LICENSE.txt')
      write(dir, 'resources/vendor/tree-sitter-cpp.wasm')
      mkdirSync(join(dir, 'Library'))
      assert.doesNotThrow(() => verifyLayout(dir))
    })
  })
})
