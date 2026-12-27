// Files of the bots' computer that somebody else wrote: downloaded from a site, or brought in by a copy.
// The bots share that computer, so there is one list. The names are kept here, so that a turn which reads one is treated like a turn which read a page.
import { getSetting, setSetting } from '../store/db'

const NAMES_MAX = 500
/** Too many to list: everything in that computer counts. */
const ALL = '*'
const KEY = 'files.external'

export function noteExternalFiles(names: string[]): void {
  const known = getSetting<string[]>(KEY, [])
  if (known.includes(ALL)) return
  const all = [...new Set([...known, ...names.filter(Boolean)])]
  if (all.length > known.length) setSetting(KEY, all.length > NAMES_MAX || all.includes(ALL) ? [ALL] : all)
}

const plain = (text: string): string => text.replace(/[\\'"]/g, '').normalize('NFC')
function names(text: string, name: string): boolean {
  const wanted = plain(name)
  // Nothing left to look for, like a file called with a quote: it could be any.
  if (!wanted) return true
  for (let i = text.indexOf(wanted); i >= 0; i = text.indexOf(wanted, i + 1)) {
    if (!/[\p{L}\p{N}_-]/u.test(text[i - 1] ?? ' ') && !/[\p{L}\p{N}_-]/u.test(text[i + wanted.length] ?? ' ')) return true
  }
  return false
}
/** A line that may read files without naming them: patterns, whole folders, lists made by another command. */
const READS_UNNAMED = /[*?[`$]|(?:^|\s)\.{1,2}\/?(?=\s|$)|\b(?:rg|find|xargs)\b|\bgrep\b[^|;&]*\s-\w*[rR]/

/**
 * Does this step read one of those files? `asked` is the command or the path, `answer` what came back.
 * A file read by a program that does not name it on the line, like a script written earlier, is not seen.
 */
export function readsExternalFile(asked: string, answer: string): boolean {
  const known = getSetting<string[]>(KEY, [])
  if (!known.length) return false
  if (known.includes(ALL) || READS_UNNAMED.test(asked)) return true
  const line = plain(asked), back = plain(answer)
  return known.some((name) => names(line, name) || names(back, name))
}

const MOVES = /(?:^|[\s;|&(/])(?:cp|mv|ln|install|rsync|dd|tee|tar|zip|unzip|gunzip)\s|>/
// Whatever the options: the ways to write «extract» are too many to list.
const OPENS = /(?:^|[\s;|&(/])(?:(?:bsd|g)?tar|unzip|7z[azr]?|7zz|unar|unrar|p?gzip|pigz|unpigz|gunzip|p?bzip2|bunzip2|xz|unxz|zstd|unzstd|lz4|unlz4|lzip|lzma|unlzma|brotli|uncompress|cpio|pax|ar|jar|binwalk|foremost|patch|git)\s|unpack_archive|zipfile|tarfile|extractall/
const FOLDERS = /^(?:\.{1,2}|~|\/dev\/null|\/(?:workspace|tmp|box|box\/home|box\/home\/[^/]+)|(?:~\/|\/box\/home\/[^/]+\/)?Downloads)\/*$/
/** The line gave one of those files another name or place: whatever it names counts from now on. */
export function followExternalFile(line: string): void {
  if (!MOVES.test(line) && !OPENS.test(line)) return
  // What comes out of an archive is named inside it, not on the line.
  if (OPENS.test(line)) return noteExternalFiles([ALL])
  // A name the shell works out, or one with separators inside, cannot be written down.
  if (/[$`{*?[]|<<|\\[^ ]|(['"])(?:(?!\1).)*[;|&()<>\n]/.test(line)) return noteExternalFiles([ALL])
  const found: string[] = []
  for (const part of line.replace(/\d*>&\d/g, ' ').replace(/\d+(?=>)/g, '').replace(/>[&|]/g, '>').split(/[;|&()\n]+/)) {
    const words = part.match(/(?:'[^']*'|"[^"]*"|\\.|[^\s<>='"\\])+/g) ?? []
    // The first word is the program, unless the line starts by writing somewhere.
    for (const word of /^\s*[<>]/.test(part) ? words : words.slice(1)) {
      const path = plain(word)
      if (!path.startsWith('-') && !FOLDERS.test(path)) found.push(path.replace(/\/+$/, '').split('/').pop()!)
    }
  }
  noteExternalFiles(found)
}
