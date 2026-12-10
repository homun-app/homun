// Connectors — la scelta dell'account nel blocco.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

import { composioToolkitName } from '../composio-meta'
// K6 (ritocchi): composioToolkitOfSlug vive in shared (lo usa anche il renderer)
import { composioToolkitOfSlug } from '../../../shared/composio-names'
import type { ComposioBatchItem } from './batch'

// ---- CA3 (fase composio-account): la scelta dell'account nel blocco ----

/** Gli account di un toolkit come servono al blocco (alias o id). */
export interface BatchAccountRef {
  accountId: string | null
  alias?: string
}

/**
 * CA3 punto 3 (PURa): il toolkit di un'azione del blocco ha PIÙ account
 * attivi e la voce non ha `account`? Composio NON si chiama: il risultato
 * per il modello dice quali sono e di passare `account` (o chiedere
 * all'utente con ask_user). Null se ogni voce è a posto. Una frase per ogni
 * toolkit carente.
 */
export function missingAccountOfItems(
  items: readonly ComposioBatchItem[],
  connectedSlugs: readonly string[],
  accountsOf: (toolkit: string) => ReadonlyArray<BatchAccountRef>
): string | null {
  const missing = new Map<string, ReadonlyArray<BatchAccountRef>>()
  for (const item of items) {
    if (!item.slug || item.account) continue
    const toolkit = composioToolkitOfSlug(item.slug, connectedSlugs)
    if (missing.has(toolkit)) continue
    const accounts = accountsOf(toolkit)
    if (accounts.length >= 2) missing.set(toolkit, accounts)
  }
  if (missing.size === 0) return null
  return [...missing.entries()]
    .map(([toolkit, accounts]) => {
      const name = composioToolkitName(toolkit)
      // BR4 (fase box-rete): l'account senza alias si mostra col suo
      // accountId, che Composio ACCETTA in `account` — «account N» è un nome
      // nostro, il modello lo ripasserebbe e Composio non lo conosce
      // (succede con gli account collegati fuori da Homun)
      const names = accounts.map((a, i) => a.alias ?? a.accountId ?? `account ${i + 1}`).join(', ')
      return `${name} has ${accounts.length} accounts: ${names}. Pass \`account\` with the one the user means; if unclear, ask them with ask_user.`
    })
    .join(' ')
}
