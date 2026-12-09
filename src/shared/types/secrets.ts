// Tipi condivisi — secrets. Riesportati da src/shared/types.ts.

/**
 * Fase 13 (correzione L1): UN solo nome per ogni tipo di segreto. La chiave
 * logica (quella che UI e RPC si passano) mappa alla chiave dello store cifrato:
 * prima la scheda Installati scriveva 'headers' e il resolver leggeva
 * 'staticHeaders', e la chiave non arrivava mai al server.
 */
export const SECRET_KIND = {
  headers: 'staticHeaders',
  env: 'env',
  userConfig: 'userConfig',
  bearer: 'bearer'
} as const

export type SecretKind = keyof typeof SECRET_KIND
