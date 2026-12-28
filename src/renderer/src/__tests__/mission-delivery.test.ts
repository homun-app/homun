import './render-helper-install'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import type { MissionInfo } from '../../../shared/types/groups'
import { renderHtml, parseHtml, findAll, textOf } from './render-helper'

const { MissionComparison, criterionLabels } = await import('../components/MissionComparison')
function render(result: string) {
  const info = { result, state: 'review' } as MissionInfo
  return parseHtml(renderHtml(createElement(MissionComparison, { info, confirmed: false })))
}

const prices = '| SKU | Delta |\n|---|---:|\n| P | **+6%** |\n| Q | +5% |'

describe('mission delivery tables', () => {
  it('keeps the closing citation outside the table and exposes the original', () => {
    const view = render('Iris\n' + prices + '\nSolo P supera il 5%. «U da 0 a 3» [Iris]')
    const tables = findAll(view, n => n.tag === 'table')
    expect(tables).toHaveLength(1)
    expect(findAll(tables[0], n => n.tag === 'th').map(n => n.attrs.scope)).toEqual(['col', 'col'])
    expect(findAll(tables[0], n => n.tag === 'td').map(textOf)).toEqual(['P', '+6%', 'Q', '+5%'])
    expect(textOf(tables[0])).not.toContain('[Iris]')
    expect(textOf(view)).toContain('«U da 0 a 3» [Iris]')
    expect(textOf(view)).toContain('Mostra testo originale')
  })

  it('keeps column headings visible and follows column alignment in a single scroll area', () => {
    const view = render('Name | Before | Note\n--- | ---: | :---:\nPaper | 12 | unchanged')
    const table = findAll(view, n => n.tag === 'table')[0]
    expect(findAll(table, n => n.tag === 'thead')[0].attrs.class).toContain('sticky')
    expect(findAll(table, n => n.tag === 'th').map(n => n.attrs.class.match(/\btext-(left|right|center)\b/)?.[0]))
      .toEqual(['text-left', 'text-right', 'text-center'])
    const cells = findAll(table, n => n.tag === 'td')
    expect(cells[1].attrs.class).toContain('text-right')
    expect(cells[2].attrs.class).toContain('text-center')
    expect(findAll(view, n => n.attrs.tabindex === '0')).toHaveLength(1)
  })

  it('handles multiple tables, escaped pipes and inert model content', () => {
    const view = render(prices + '\n\n![image](https://example.invalid/x)\n\nA | B\n---|---\na\\|b | [link](https://example.invalid) <img src=x>')
    expect(findAll(view, n => n.tag === 'table')).toHaveLength(2)
    expect(findAll(view, n => ['img', 'a', 'input'].includes(n.tag))).toHaveLength(0)
    expect(textOf(view)).toContain('a|b')
    expect(textOf(view)).toContain('https://example.invalid')
  })

  it.each(['Plain | text', '```\n' + prices + '\n```', prices + '\n| X | Y | EXTRA |'])('leaves non-tables and ambiguous rows intact %#', text => {
    const view = render(text)
    expect(findAll(view, n => n.tag === 'table')).toHaveLength(0)
    expect(findAll(view, n => (n.attrs.class ?? '').includes('whitespace-pre-wrap')).map(n => n.text)).toEqual([text])
  })
})

it('identifies repeated criteria by the same positions as the source selector', () => {
  const info = {
    criteria: ['Data', 'Data', '1. Data'], result: 'Draft 29, delivery 27', state: 'review',
    comparison: { before: 'Draft 27, delivery 29', needsReview: true, preserved: [0],
      changedEvidence: [1], removedNumbers: [] }
  } as unknown as MissionInfo
  const view = parseHtml(renderHtml(createElement(MissionComparison, { info, confirmed: false })))
  expect(textOf(view)).toContain('Da conservare · 1. Data')
  expect(textOf(view)).toContain('Riferimento perso · 2. Data')
})

it('keeps unique labels intact and disambiguates visually identical labels without editing criteria', () => {
  const criteria = ['Data', 'Consegna']
  expect(criterionLabels(criteria)).toEqual(criteria)
  const repeated = ['Data  bozza', 'Data bozza', '1. Data bozza']
  expect(criterionLabels(repeated)).toEqual(['1. Data  bozza', '2. Data bozza', '3. 1. Data bozza'])
  expect(repeated[0]).toBe('Data  bozza')
})
