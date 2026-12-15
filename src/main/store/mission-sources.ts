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

// Literal checks concern the entire reviewed version. Relevance is a human decision.
export function checkSources(row: Stored, text: string | null) {
  const delivery = text?.normalize('NFC')
  return storedSources(row).map(source => ({
    ...source,
    citationMissing: delivery !== undefined && !delivery.includes('[' + source.citation + ']'),
    excerptMissing: delivery !== undefined && !!source.excerpt && !delivery.includes('«' + source.excerpt + '» [' + source.citation + ']')
  }))
}

export function evidenceGaps(row: Stored & { criteria?: unknown }, text: unknown) {
  if (typeof text !== 'string') return { missingDelivery: true }
  const criteria: string[] = JSON.parse(String(row.criteria))
  const missingEvidence = checkSources(row, text)
    .filter(s => s.citationMissing || s.excerptMissing)
    .map(s => ({
      criterion: s.criterion === null ? null : criteria[s.criterion],
      requiredCitation: '[' + s.citation + ']',
      missing: s.citationMissing ? 'citation' : 'exactQuoteWithCitation'
    }))
  return missingEvidence.length ? { missingEvidence } : {}
}
