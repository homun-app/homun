// Connectors — la risposta salvata nella workbench.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

// ---- la risposta «salvata nella workbench» (V3 della prova vera) ----

/**
 * V3 (grave, dalla prova vera): anche con sync_response_to_workbench false,
 * per una risposta grande Composio restituisce solo un'anteprima
 * (data_preview, structure_info), il percorso di un file REMOTO e un
 * next_steps che dice di scrivere codice per leggere il file salvato — e il
 * bot è andato a cercare il file SUL MAC dell'utente. La workbench non è
 * offerta (C3): la nota fissa dice al modello che il file è remoto, che non
 * sta su questo computer e di NON cercarlo mai in locale.
 */
export const WORKBENCH_SPILL_NOTE =
  "The full response was stored in Composio's remote workbench, which is not available in Homun and is not on this computer: never search for it locally. Use the preview above, or call the action again asking for less data (for example fewer results, metadata only, or a narrower query)."

/** Un campo stringa è un percorso di file remoto della workbench? */
function isRemoteFilePath(key: string, value: string): boolean {
  if (!value.startsWith('/')) return false
  return /(?:file|path|response)/i.test(key) || /\/workbench\//i.test(value)
}

/** Un nodo del risultato è «salvato nella workbench»? (anteprima, struttura, file remoto o next_steps che parla di codice) */
function isWorkbenchSpillNode(record: Record<string, unknown>): boolean {
  if ('data_preview' in record || 'structure_info' in record) return true
  const nextSteps = typeof record.next_steps === 'string' ? record.next_steps : ''
  if (nextSteps && /\b(code|parse|saved|workbench|file)\b/i.test(nextSteps)) return true
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string' && isRemoteFilePath(key, value)) return true
  }
  return false
}

/**
 * V3: riconosce una risposta «salvata nella workbench» e la PULISCE per il
 * modello: tolti next_steps, structure_info e i percorsi di file remoti
 * (le istruzioni sul codice e sui file), tenuta l'anteprima (data_preview),
 * e in coda la nota fissa WORKBENCH_SPILL_NOTE. Null per una risposta
 * normale: il chiamante mantiene il testo identico.
 */
export function workbenchSpillOf(output: string): string | null {
  let root: unknown
  try {
    root = JSON.parse(output)
  } catch {
    return null
  }
  let spilled = false
  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean)
    if (!node || typeof node !== 'object') return node
    const record = node as Record<string, unknown>
    const spill = isWorkbenchSpillNode(record)
    if (spill) spilled = true
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(record)) {
      // tolto dal testo per il modello: le istruzioni sul codice e sui file
      if (spill && (key === 'next_steps' || key === 'structure_info')) continue
      if (spill && typeof value === 'string' && isRemoteFilePath(key, value)) continue
      out[key] = clean(value)
    }
    return out
  }
  const cleaned = clean(root)
  if (!spilled) return null
  return `${JSON.stringify(cleaned)}\n${WORKBENCH_SPILL_NOTE}`
}
