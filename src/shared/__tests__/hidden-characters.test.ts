import { expect, it } from 'vitest'
import { markHiddenCharacters } from '../hidden-characters'

it('draws what a person could not see in a command, a path or an address', () => {
  expect(markHiddenCharacters('rm \u202Egpj.exe')).toBe('rm \\u{202e}gpj.exe')
  expect(markHiddenCharacters('pay\u200Bpal.com')).toBe('pay\\u{200b}pal.com')
  expect(markHiddenCharacters('ls\u2028rm -rf ~')).toBe('ls\\u{2028}rm -rf ~')
  expect(markHiddenCharacters('echo ok\rrm x')).toBe('echo ok\\u{d}rm x')
})

it('leaves ordinary text, accents, emoji and new lines alone', () => {
  const text = 'echo "perché 👍"\n\tls ~/Città\r\n'
  expect(markHiddenCharacters(text)).toBe(text)
})
