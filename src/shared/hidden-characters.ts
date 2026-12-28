// Adapted from Rakazo (packages/core/src/messages/text-safety.ts), Apache 2.0.
// Stricter than the original: joiners and right-to-left marks are drawn too,
// because in a command, a path or an address they can hide what will run.
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

/** Draws each hidden character as `\u{…}`, for display only: what runs is never changed. */
export function markHiddenCharacters(value: string): string {
  return value.replace(HIDDEN_CHARACTERS, (character, at: number) =>
    character === '\n' || character === '\t' || (character === '\r' && value[at + 1] === '\n')
      ? character
      : `\\u{${character.codePointAt(0)!.toString(16)}}`)
}

// A joiner or a variation selector is part of an emoji only right inside one.
const EMOJI = /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|[0-9#*]\uFE0F\u20E3/gu
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu

/** The characters a person cannot see in a text they are about to save, as `U+200B`. Emoji, new lines and tabs are fine. */
export function unseenCharacters(value: string): string[] {
  const found = value.replace(/\r\n/g, '\n').replace(EMOJI, 'x').match(UNSEEN) ?? []
  return [...new Set(found.filter((c) => c !== '\n' && c !== '\t').map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`))]
}
