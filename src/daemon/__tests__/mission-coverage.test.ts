import { expect, it } from 'vitest'
import { checkSources, evidenceGaps, sourceBrief } from '../../main/store/mission-sources'

const row = { criteria: JSON.stringify(['Totale', 'Data', 'Lingua']), sources: JSON.stringify([
  { criterion: 0, citation: 'A', excerpt: 'caffè' },
  { criterion: 0, citation: 'B', excerpt: '10 euro', document: { name: 'private.txt', sha256: 'private' } },
  { criterion: 1, citation: 'C' }, { criterion: null, citation: 'D' }
]) }

it('keeps missing references, wrong quotes and general evidence distinct and private', () => {
  expect(evidenceGaps(row, '«caffe\u0300» [A] «11 euro» [B]')).toEqual({ missingEvidence: [
    { criterion: 'Totale', requiredCitation: '[B]', missing: 'exactQuoteWithCitation' },
    { criterion: 'Data', requiredCitation: '[C]', missing: 'citation' },
    { criterion: null, requiredCitation: '[D]', missing: 'citation' }
  ] })
})
it('reports an absent draft separately and recomputes gaps for each delivery', () => {
  expect(evidenceGaps(row, null)).toEqual({ missingDelivery: true })
  expect(checkSources(row, null).some(s => s.citationMissing || s.excerptMissing)).toBe(false)
  expect(evidenceGaps(row, '«caffè» [A] «10 euro» [B] [C] [D]')).toEqual({})
  expect(evidenceGaps(row, '[B] [C] [D]').missingEvidence).toHaveLength(2)
})

it('disambiguates identical criterion names in both the brief and the correction', () => {
  const duplicate = { ...row, criteria: JSON.stringify(['Verifica', 'Verifica', 'Lingua']) }
  for (const sources of [sourceBrief(duplicate).sources, evidenceGaps(duplicate, '').missingEvidence]) {
    expect(sources?.map(s => 'criterionIndex' in s ? s.criterionIndex : null)).toEqual([0, 0, 1, null])
    expect(JSON.stringify(sources)).not.toContain('private')
  }
})
