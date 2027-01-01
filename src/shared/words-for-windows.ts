// The sentences of the app are written for the Mac, the first system of Homun. On Windows the catalogue is rewritten
// once, when it is loaded: a new sentence needs nothing more. What people and bots write never passes from here, and
// the sentences about Apple stay as they are, because they belong to the Mac only.
import type { Messages } from '@lingui/core'

const WORDS: Array<[RegExp, string]> = [
  [/nel Portachiavi del Mac\b/g, 'sul PC'],
  [/in (your|the) Mac’s Keychain/g, 'on $1 PC'],
  [/nel Finder\b/g, 'in Esplora file'],
  [/\bFinder\b/g, 'File Explorer'],
  [/the Trash\b/g, 'the Recycle Bin'],
  [/\bMac\b/g, 'PC']
]

const sentence = (text: string): string =>
  /Apple|macOS/.test(text) ? text : WORDS.reduce((t, [from, to]) => t.replace(from, to), text)

function rewrite(part: unknown): unknown {
  if (typeof part === 'string') return sentence(part)
  if (Array.isArray(part)) return part.map(rewrite)
  if (part && typeof part === 'object') return Object.fromEntries(Object.entries(part).map(([k, v]) => [k, rewrite(v)]))
  return part
}

/** A catalogue as this system reads it. */
export function forThisSystem(messages: Messages, windows = onWindows()): Messages {
  return windows ? rewrite(messages) as Messages : messages
}

/** In a page the browser knows, elsewhere Node does. */
function onWindows(): boolean {
  return typeof window !== 'undefined' ? /Windows/.test(navigator.userAgent) : process.platform === 'win32'
}
