// Files of the bots' computer that somebody else wrote: downloaded from a site, or brought in by a copy.
// Their names are kept here, so that a turn which reads one is treated like a turn which read a page.
import { getSetting, setSetting } from '../store/db'

export const SHARED_FILES = 'shared'
const NAMES_MAX = 500
/** Too many to list: everything in that computer counts. */
const ALL = '*'
const key = (owner: string): string => `files.external.${owner}`

export function noteExternalFiles(owner: string, names: string[]): void {
  const known = getSetting<string[]>(key(owner), [])
  if (known.includes(ALL)) return
  const all = [...new Set([...known, ...names.filter(Boolean)])]
  if (all.length > known.length) setSetting(key(owner), all.length > NAMES_MAX ? [ALL] : all)
}

const plain = (text: string): string => text.replace(/[\\'"]/g, '').normalize('NFC')
function names(text: string, name: string): boolean {
  const wanted = plain(name)
  for (let i = text.indexOf(wanted); i >= 0; i = text.indexOf(wanted, i + 1)) {
    if (!/[\p{L}\p{N}_-]/u.test(text[i - 1] ?? ' ') && !/[\p{L}\p{N}_-]/u.test(text[i + wanted.length] ?? ' ')) return true
  }
  return false
}
/** A line that may read files without naming them: patterns, whole folders, lists made by another command. */
const READS_UNNAMED = /[*?[`]|\$\(|(?:^|\s)\.{1,2}\/?(?=\s|$)|\b(?:rg|find|xargs)\b|\bgrep\b[^|;&]*\s-\w*[rR]/

/**
 * Does this step read one of those files? `asked` is the command or the path, `answer` what came back.
 * A file renamed by a program that does not say so is not followed.
 */
export function readsExternalFile(owner: string, asked: string, answer: string): boolean {
  const known = [...getSetting<string[]>(key(owner), []), ...getSetting<string[]>(key(SHARED_FILES), [])]
  if (!known.length) return false
  if (known.includes(ALL) || READS_UNNAMED.test(asked)) return true
  const line = plain(asked), back = plain(answer)
  return known.some((name) => names(line, name) || names(back, name))
}
