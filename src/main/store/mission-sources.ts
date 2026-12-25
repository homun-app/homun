import type { DatabaseSync } from 'node:sqlite'
import type { MissionSource } from '../../shared/types/groups'

type Stored = { sources?: unknown; citation?: unknown; excerpt?: unknown; document?: unknown }

export function storedSources(row: Stored): MissionSource[] {
  if (row.sources != null) return JSON.parse(String(row.sources))
  if (!row.citation) return []
  return [{ criterion: null, citation: String(row.citation), excerpt: row.excerpt ? String(row.excerpt) : null,
    document: row.document ? JSON.parse(String(row.document)) : null }]
}

// Keep the same zero-based identity as revisionTargets when names collide.
function criterionRef(criteria: string[], index: number | null) {
  if (index === null) return { criterion: null }
  const criterion = criteria[index]
  return criteria.indexOf(criterion) === criteria.lastIndexOf(criterion)
    ? { criterion }
    : { criterion, criterionIndex: index }
}

// Construct the model-facing brief by inclusion. File identities stay local.
export function sourceBrief(row: Stored & { criteria?: unknown }) {
  const criteria: string[] = JSON.parse(String(row.criteria))
  const sources = storedSources(row).map(({ criterion, citation, excerpt }) => ({
    ...criterionRef(criteria, criterion),
    requiredCitation: '[' + citation + ']',
    ...(excerpt ? { requiredQuote: '«' + excerpt + '» [' + citation + ']' } : {})
  }))
  return sources.length ? { sources } : {}
}

// Share the current request without exposing earlier drafts or verdicts to the reviewer.
export function revisionBrief(row: { previous?: unknown; feedback?: unknown; revision_targets?: unknown; criteria?: unknown }) {
  if (!row.previous) return {}
  const criteria: string[] = JSON.parse(String(row.criteria))
  return {
    correction: row.feedback,
    ...(row.revision_targets ? {
      revisionTargets: (JSON.parse(String(row.revision_targets)) as number[]).map(index => ({ index, criterion: criteria[index] }))
    } : {})
  }
}

/** The user's own corrections to earlier missions of the same team, oldest first. Nothing else from those missions. */
export function earlierCorrections(db: DatabaseSync, group: number, root: number): string[] {
  const rows = db.prepare(`SELECT feedback, max(root) AS at FROM team_missions
    WHERE group_id=? AND root<? AND feedback IS NOT NULL GROUP BY feedback ORDER BY at DESC LIMIT 5`).all(group, root)
  return rows.map(r => String(r.feedback)).reverse()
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
      ...criterionRef(criteria, s.criterion),
      requiredCitation: '[' + s.citation + ']',
      missing: s.citationMissing ? 'citation' : 'exactQuoteWithCitation'
    }))
  return missingEvidence.length ? { missingEvidence } : {}
}
