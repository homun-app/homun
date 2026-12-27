import { beforeEach, expect, it, vi } from 'vitest'

const settings = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../../store/db', () => ({
  getSetting: (k: string, d: unknown) => settings.get(k) ?? d,
  setSetting: (k: string, v: unknown) => { settings.set(k, v) }
}))
const { followExternalFile, noteExternalFiles, readsExternalFile, SHARED_FILES } = await import('../external-files')
beforeEach(() => settings.clear())

it('a computer without files of others reads everything as before', () => {
  expect(readsExternalFile('bot', 'cat *', 'x')).toBe(false)
})

it.each(['cat Downloads/listino.csv', "cat 'Downloads/list'ino.csv", 'cat *.csv', 'grep -rn viti .', 'cat $(ls)', 'cat Rossi\\ srl/nota.txt', 'python3 x.py < listino.csv'])('sees a line that reads one (%s)', (line) => {
  noteExternalFiles('bot', ['listino.csv', 'Rossi srl'])
  expect(readsExternalFile('bot', line, '')).toBe(true)
})

it('sees one named only by the answer, and leaves the rest and the other bots alone', () => {
  noteExternalFiles('bot', ['listino.csv'])
  expect(readsExternalFile('bot', 'ls', 'mio.txt\nlistino.csv')).toBe(true)
  expect(readsExternalFile('bot', 'cat mio-listino.csv', 'ok')).toBe(false)
  expect(readsExternalFile('altro', 'cat listino.csv', '')).toBe(false)
  noteExternalFiles(SHARED_FILES, ['comune.md'])
  expect(readsExternalFile('altro', 'cat /workspace/comune.md', '')).toBe(true)
})

it.each([['mv listino.csv prezzi', 'cat prezzi'], ["cp Downloads/listino.csv 'a b.csv'", 'cat "a b.csv"'], ['grep viti listino.csv > /box/home/bot/viti.txt', 'cat viti.txt']])('follows a file to its new name (%s)', (line, later) => {
  noteExternalFiles('bot', ['listino.csv'])
  followExternalFile('bot', line)
  expect(readsExternalFile('bot', later, '')).toBe(true)
  expect(readsExternalFile('bot', 'cat mio.txt', '')).toBe(false)
})

it('with more names than it can list, everything counts', () => {
  noteExternalFiles('bot', Array.from({ length: 501 }, (_, i) => `f${i}.txt`))
  expect(readsExternalFile('bot', 'cat mio.txt', '')).toBe(true)
})
