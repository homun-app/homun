// Connectors — i consensi per azione e il flag sync_response_to_workbench.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

// ---- i consensi per azione (C2 punto 3) ----

/** La chiave di regola/grant di un'azione del blocco: mai per lo strumento del blocco. */
export function composioActionKey(slug: string): string {
  return `composio-action:${slug.trim().toUpperCase()}`
}

// ---- sync_response_to_workbench (C3) ----

/**
 * Il server richiede `sync_response_to_workbench` nello schema (required),
 * ma la workbench NON è offerta al modello (C3): il file salvato là non
 * servirebbe al bot. Si forza SEMPRE false negli argomenti prima del gate e
 * dell'esecuzione, così anche la card mostra ciò che verrà davvero eseguito.
 */
export function forceSyncResponseToWorkbenchOff(args: Record<string, unknown>): Record<string, unknown> {
  return { ...args, sync_response_to_workbench: false }
}
