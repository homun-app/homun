import { expect, it } from 'vitest'
import { applyExactEdits } from '../charts'

const doc = '# Piano\n\n- Santuario di Hakone con il torii sul lago (prima delle 9).\n- Cena a Kyoto.\n- Cena a Kyoto.\n| Voce | Prezzo |'

it('reports every edit that does not match at once, with the real line to copy', () => {
  const r = applyExactEdits(doc, [
    { old: '# Piano', new: '# Viaggio' },
    { old: 'Santuario di Hakone con il torii (prima delle 9)', new: 'x' },
    { old: 'Cena a Kyoto.', new: 'x' },
    { old: 'zzz qqq', new: 'x' }
  ])
  expect(r.ok).toBe(false)
  const error = (r as { error: string }).error
  expect(error).toContain('edit no. 2')
  expect(error).toContain('- Santuario di Hakone con il torii sul lago (prima delle 9).')
  expect(error).toMatch(/edit no\. 3.*2 times/)
  expect(error).toContain('edit no. 4')
  expect(error).not.toContain('edit no. 1:')
  expect(error).toContain('no edit applied')
})

it('writes dollar signs in the new text exactly as given', () => {
  expect(applyExactEdits('Prezzo: X', [{ old: 'X', new: "$$5, $&, $'" }])).toEqual({ ok: true, text: "Prezzo: $$5, $&, $'" })
})
