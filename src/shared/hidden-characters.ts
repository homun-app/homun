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
