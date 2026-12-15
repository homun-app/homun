import type { MissionSource } from '../../shared/types/groups'

type Stored = { sources?: unknown; citation?: unknown; excerpt?: unknown; document?: unknown }

export function storedSources(row: Stored): MissionSource[] {
  if (row.sources != null) return JSON.parse(String(row.sources))
  if (!row.citation) return []
  return [{ criterion: null, citation: String(row.citation), excerpt: row.excerpt ? String(row.excerpt) : null,
    document: row.document ? JSON.parse(String(row.document)) : null }]
}

// Construct the model-facing brief by inclusion. File identities stay local.
export function sourceBrief(row: Stored & { criteria?: unknown }) {
  const criteria: string[] = JSON.parse(String(row.criteria))
  const sources = storedSources(row).map(({ criterion, citation, excerpt }) => ({
    criterion: criterion === null ? null : criteria[criterion],
    requiredCitation: '[' + citation + ']',
    ...(excerpt ? { requiredQuote: '«' + excerpt + '» [' + citation + ']' } : {})
  }))
  return sources.length ? { sources } : {}
}
