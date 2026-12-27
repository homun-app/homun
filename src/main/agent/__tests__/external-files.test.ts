import { beforeEach, expect, it, vi } from 'vitest'

const settings = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../../store/db', () => ({
  getSetting: (k: string, d: unknown) => settings.get(k) ?? d,
  setSetting: (k: string, v: unknown) => { settings.set(k, v) }
}))
const { followExternalFile, noteExternalFiles, readsExternalFile } = await import('../external-files')
beforeEach(() => settings.clear())

it('a computer without files of others reads everything as before', () => {
  expect(readsExternalFile('cat *', 'x')).toBe(false)
})

it.each(['cat Downloads/listino.csv', "cat 'Downloads/list'ino.csv", 'cat *.csv', 'grep -rn viti .', 'cat $(ls)', 'f=list; cat $f*', 'cat Downloads/$f.csv', 'cat Rossi\\ srl/nota.txt', 'python3 x.py < listino.csv'])('sees a line that reads one (%s)', (line) => {
  noteExternalFiles(['listino.csv', 'Rossi srl'])
  expect(readsExternalFile(line, '')).toBe(true)
})

it('sees one named only by the answer, and leaves the rest alone', () => {
  noteExternalFiles(['listino.csv'])
  expect(readsExternalFile('ls', 'mio.txt\nlistino.csv')).toBe(true)
  expect(readsExternalFile('cat mio-listino.csv', 'ok')).toBe(false)
})

it.each([['mv listino.csv prezzi', 'cat prezzi'], ['/bin/mv listino.csv prezzi', 'cat prezzi'], ["cp Downloads/listino.csv 'a b.csv'", 'cat "a b.csv"'], ['cp listino.csv /workspace/.nota', 'cat /workspace/.nota'], ['cp listino.csv x', 'cat x'], ['mv listino.csv cat', 'less cat'], ['> tmp cat listino.csv', 'cat tmp'], ['cat listino.csv 2>/dev/null >y', 'cat y'], ['cp listino.csv "$D"', 'cat altro'], ['dd if=listino.csv of=copia', 'cat copia'], ['cat listino.csv >|y', 'cat y'], ['cat listino.csv >&y', 'cat y'], ['cp listino.csv \\\n y', 'cat y'], ["cp listino.csv 'a;b'", "cat 'a;b'"], ['cp listino.{csv,txt}', 'cat listino.txt'], ['grep viti listino.csv > /box/home/bot/viti.txt', 'cat viti.txt']])('follows a file to its new name (%s)', (line, later) => {
  noteExternalFiles(['listino.csv'])
  followExternalFile(line)
  expect(readsExternalFile(later, '')).toBe(true)
})

it('a copy inside the usual folders does not mark the folders', () => {
  followExternalFile('cp listino.csv Downloads/ && cp listino.csv /box/home/bot/Downloads && cp listino.csv /workspace 2>/dev/null')
  expect(readsExternalFile('cat /workspace/mio.txt Downloads/altro.txt', '')).toBe(false)
})

it('a file called with a quote alone does not stop the search', () => {
  noteExternalFiles(["'"])
  expect(readsExternalFile('cat notes', '')).toBe(true)
})

it.each(['unzip Downloads/dati.zip', 'tar xzf dati.zip', 'tar -C fuori -xf dati.zip', 'tar -Jxf dati.zip', 'tar Jxf dati.zip', 'tar --file=dati.zip --extract', 'xz -dk dati.zip', '7z x dati.zip', 'gzip -kd dati.zip', "python3 -c 'import zipfile' dati.zip"])('what comes out of an archive counts too (%s)', (line) => {
  noteExternalFiles(['dati.zip'])
  expect(readsExternalFile(line, '')).toBe(true)
  followExternalFile(line)
  expect(readsExternalFile('cat nota-dentro.txt', '')).toBe(true)
})

it('with more names than it can list, everything counts', () => {
  noteExternalFiles(Array.from({ length: 501 }, (_, i) => `f${i}.txt`))
  expect(readsExternalFile('cat mio.txt', '')).toBe(true)
})
