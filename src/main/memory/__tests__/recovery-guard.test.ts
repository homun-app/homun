import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { assertLiveProfile } from '../recovery-guard'

const MARKER = 'DO-NOT-RESTORE.txt'
const BACKUP = 'memory-backup-schema24-2026-01-01'

describe('assertLiveProfile', () => {
  let dataDir: string

  beforeEach(() => {
    dataDir = mkdtempSync(join(TEST_TMP_BASE, 'recovery-'))
  })

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('allows a missing memory folder', () => {
    expect(() => assertLiveProfile(dataDir)).not.toThrow()
  })

  it('allows a memory folder without the marker', () => {
    mkdirSync(join(dataDir, 'memory'))
    writeFileSync(join(dataDir, 'memory', 'notes.txt'), 'x')
    expect(() => assertLiveProfile(dataDir)).not.toThrow()
  })

  it('rejects an empty marker file', () => {
    mkdirSync(join(dataDir, 'memory'))
    writeFileSync(join(dataDir, 'memory', MARKER), '')
    expect(() => assertLiveProfile(dataDir)).toThrow(/DO-NOT-RESTORE\.txt/)
  })

  it('rejects a marker file with content', () => {
    mkdirSync(join(dataDir, 'memory'))
    writeFileSync(join(dataDir, 'memory', MARKER), 'nope')
    expect(() => assertLiveProfile(dataDir)).toThrow(/DO-NOT-RESTORE\.txt/)
  })

  it('rejects a marker directory', () => {
    mkdirSync(join(dataDir, 'memory', MARKER), { recursive: true })
    expect(() => assertLiveProfile(dataDir)).toThrow(/DO-NOT-RESTORE\.txt/)
  })

  it.skipIf(process.platform === 'win32')('rejects a broken marker symlink', () => {
    mkdirSync(join(dataDir, 'memory'))
    symlinkSync(
      join(dataDir, 'memory', 'gone.txt'),
      join(dataDir, 'memory', MARKER),
    )
    expect(() => assertLiveProfile(dataDir)).toThrow(/DO-NOT-RESTORE\.txt/)
  })

  it.skipIf(process.platform === 'win32')('rejects a valid marker symlink', () => {
    const target = join(dataDir, 'target.txt')
    writeFileSync(target, 'x')
    mkdirSync(join(dataDir, 'memory'))
    symlinkSync(target, join(dataDir, 'memory', MARKER))
    expect(() => assertLiveProfile(dataDir)).toThrow(/DO-NOT-RESTORE\.txt/)
  })

  it('allows the marker under the sibling backup folder', () => {
    mkdirSync(join(dataDir, BACKUP), { recursive: true })
    writeFileSync(join(dataDir, BACKUP, MARKER), '')
    mkdirSync(join(dataDir, 'memory'))
    expect(() => assertLiveProfile(dataDir)).not.toThrow()
  })
})
