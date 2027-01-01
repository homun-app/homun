import { expect, it } from 'vitest'
import type { Messages } from '@lingui/core'
import { messages as it_ } from '../../renderer/src/locales/it/messages.mjs'
import { messages as en } from '../../renderer/src/locales/en/messages.mjs'
import { forThisSystem } from '../words-for-windows'

const texts = (messages: Messages): string[] => Object.values(messages).map((m) => JSON.stringify(m))

it('on Windows only the sentences about Apple name the Mac, and no value changes its name', () => {
  for (const catalogue of [it_ as Messages, en as Messages]) {
    const windows = forThisSystem(catalogue, true)
    expect(Object.keys(windows)).toEqual(Object.keys(catalogue))
    expect(texts(windows).filter((t) => /\bMac\b|Finder|Portachiavi/.test(t) && !/Apple|macOS/.test(t))).toEqual([])
    const values = (m: Messages): string[] => texts(m).flatMap((t) => t.match(/\["\w+"/g) ?? [])
    expect(values(windows)).toEqual(values(catalogue))
    expect(forThisSystem(catalogue, false)).toBe(catalogue)
  }
  expect(texts(forThisSystem(it_ as Messages, true)).join()).toContain('Lingua del PC')
  expect(texts(forThisSystem(en as Messages, true)).join()).toContain('Reveal in File Explorer')
})
