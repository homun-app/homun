import { describe, expect, it } from 'vitest'
import { withMailSearch } from '../mail-search'

describe('the search of a mail routine', () => {
  it('travels under the name of the tool, and goes away when it is emptied', () => {
    expect(withMailSearch({ max: 5, q: 'old' }, ' from rossi ', 'q')).toEqual({ max: 5, q: 'from rossi' })
    expect(withMailSearch({ max: 5, q: 'old' }, '', 'q')).toEqual({ max: 5 })
  })
  it('is refused, never dropped, when the name is not known; without a search nothing changes', () => {
    expect(withMailSearch({ max: 5 }, 'from rossi', null)).toBeNull()
    expect(withMailSearch({ max: 5 }, ' ', null)).toEqual({ max: 5 })
  })
})
