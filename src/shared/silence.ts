// da Rakazo (Apache 2.0), packages/adapters/src/silent-reply.ts
/** Il segnale esatto che un turno automatico silenzioso deve rispondere. */
export const NO_RESPONSE = 'NO_RESPONSE'

/** Il segnale da solo, una o più volte (i segmenti di un turno si uniscono senza separatori). */
const SENTINEL_ONLY = /^(?:NO_RESPONSE\s*)+$/

/** True quando il testo trimmato è SOLO il segnale, una o più volte. Prosa extra non conta. */
export function isExactNoResponse(text: string): boolean {
  return SENTINEL_ONLY.test(text.trim())
}
