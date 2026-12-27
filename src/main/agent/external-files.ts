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
 * A file made by a program that does not name it on the line, like the contents of an archive, is not followed.
 */
export function readsExternalFile(owner: string, asked: string, answer: string): boolean {
  const known = [...getSetting<string[]>(key(owner), []), ...getSetting<string[]>(key(SHARED_FILES), [])]
  if (!known.length) return false
  if (known.includes(ALL) || READS_UNNAMED.test(asked)) return true
  const line = plain(asked), back = plain(answer)
  return known.some((name) => names(line, name) || names(back, name))
}

const MOVES = /(?:^|[\s;|&(])(?:cp|mv|ln|install|rsync|dd|tee|tar|zip|unzip|gunzip)\s|>/
/** The line gave one of those files another name or place: whatever it names counts from now on. */
export function followExternalFile(owner: string, line: string): void {
  if (!MOVES.test(line)) return
  const words = line.split(/(?<!\\)[\s;|&<>()]+/).map((w) => plain(w).replace(/\/+$/, '').split('/').pop()!)
  noteExternalFiles(owner, words.filter((w) => w.length > 1 && !/^[-$.*]/.test(w) && !/^(?:cp|mv|ln|install|rsync|dd|tee|tar|zip|unzip|gunzip|cat|cd|Downloads|home|box|workspace|tmp)$/.test(w)))
}
