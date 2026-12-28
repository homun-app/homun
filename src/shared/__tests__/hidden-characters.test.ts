import { expect, it } from 'vitest'
import { markHiddenCharacters, unseenCharacters } from '../hidden-characters'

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

it('finds what a person could not see in a text to save, not the joiners inside an emoji', () => {
  expect(unseenCharacters('Città 👨‍👩‍👧 ❤️ 👍🏽 3️⃣ 🏳️‍🌈\n\tperché\r\n')).toEqual([])
  expect(unseenCharacters('leggere\u200D la posta')).toEqual(['U+200D'])
  expect(unseenCharacters('a\uFE0F b\u{E0041} c\u3164 d\u202E e\u200B e\u200B')).toEqual(['U+FE0F', 'U+E0041', 'U+3164', 'U+202E', 'U+200B'])
})
