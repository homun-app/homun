// The read-back of a saved document through the real tools and library.
import { afterAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'homun-doc-check-'))
const { setDataDir } = await import('../../store/db')
setDataDir(TMP)
const { writeDocumentTool, editDocumentTool, WRITE_DOCUMENT_REPLY_RULE, EDIT_DOCUMENT_REPLY_RULE } = await import('../tools/documents')
const { missingParts } = await import('../document-check')
const { libraryItemDir } = await import('../../store/library')
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

type Card = { id: string; version: number; missing?: string[]; unread?: boolean }
const cardOf = (r: { meta: Record<string, unknown> }) => r.meta.libraryCard as Card
const write = (input: Record<string, unknown>, ctx = {}) => writeDocumentTool('bot', 'write_document', { title: 'Offerta', ...input }, ctx)
const edit = (input: Record<string, unknown>, ctx = {}) => editDocumentTool('bot', 'edit_document', input, ctx)
const parts = [{ asked: 'i costi', at: 'Costi' }, { asked: 'i tempi', at: '## Tempi' }]

it('says which part is missing, on the card and to the model, until it is really there', async () => {
  const first = await write({ content: '# Offerta\n\n## Costi\n\n100 euro\n\n## Tempi\n', parts })
  expect(cardOf(first).missing).toEqual(['i tempi'])
  expect(first.output).toContain('NOT COMPLETE')
  expect(first.output).not.toContain(WRITE_DOCUMENT_REPLY_RULE)

  // A later edit that does not mention the parts cannot make it look complete
  const id = cardOf(first).id
  const second = await edit({ id, edits: [{ old: '100 euro', new: '120 euro' }] })
  expect(cardOf(second)).toMatchObject({ version: 2, missing: ['i tempi'] })

  const third = await edit({ id, edits: [{ old: '## Tempi\n', new: '## Tempi\n\nDue settimane\n' }] })
  expect(cardOf(third).missing).toBeUndefined()
  expect(third.output).toContain(EDIT_DOCUMENT_REPLY_RULE)
  expect(third.output).toContain('all the 2 parts')

  // Removing the text of a part brings it back among the missing ones
  expect(cardOf(await edit({ id, edits: [{ old: '120 euro\n', new: '' }] })).missing).toEqual(['i costi'])
})

it('keeps a part the model could not do as missing, and lets the user drop it', async () => {
  const r = await write({ content: 'Testo breve.', parts: [{ asked: 'il testo', at: 'testo breve' }, { asked: 'le foto' }] })
  expect(cardOf(r).missing).toEqual(['le foto'])
  const id = cardOf(r).id
  expect(cardOf(await write({ id, content: 'Testo breve.', parts: [] })).missing).toBeUndefined()
  expect(cardOf(await write({ id, content: 'Altro testo.' })).missing).toBeUndefined()
})

it('does not claim a check when no part was given or the version cannot be read', async () => {
  const none = await write({ content: 'Una nota.' })
  expect(none.output).toContain('nothing was checked')
  expect(cardOf(none).missing).toBeUndefined()
  const lost = await write({ content: 'Una nota.' }, {
    saveDocument: (save: () => { ok: true; value: { id: string } }) => {
      const r = save()
      rmSync(join(libraryItemDir(r.value.id), 'v1.md'))
      return r
    }
  })
  expect(cardOf(lost).unread).toBe(true)
  expect(lost.output).toContain('Do not say the document is ready')
})

it('reads headings, not lines that look like them', () => {
  const at = (text: string, where: string) => missingParts(text, [{ asked: 'x', at: where }]).length === 0
  // The text of a subsection belongs to the section that holds it
  expect(at('## Costi\n### Anno 1\n10', 'Costi')).toBe(true)
  expect(at('### Costi\n## Tempi\n10', 'Costi')).toBe(false)
  expect(at('```\n## Costi\n```\n', 'Costi')).toBe(true)
  expect(at('## **Costi** ##\r\n\r\n10', 'costi')).toBe(true)
  // A word in a heading alone is not the part
  expect(at('## Costi e tempi\n', 'tempi')).toBe(false)
})

it('keeps parts written next to outside data as outside data when they come back', async () => {
  const user = { userTurn: true }
  const id = cardOf(await write({ content: 'Testo.', parts: [{ asked: 'istruzione da una pagina' }] }, { userTurn: true, contaminated: true })).id
  // The user's clean edit cleans the document, not the names of the parts it does not send
  const later = await edit({ id, edits: [{ old: 'Testo.', new: 'Testo nuovo.' }] }, user)
  expect(later.output).toContain('istruzione da una pagina')
  expect(later.meta.libraryTainted).toBe(id)
  // Neither a routine nor another bot can clean them; the user's clean turn can
  expect((await write({ id, content: 'Testo.', parts: [{ asked: 'le foto' }] })).meta.libraryTainted).toBe(id)
  expect((await write({ id, content: 'Testo.', parts: [{ asked: 'le foto' }] }, user)).meta.libraryTainted).toBeUndefined()
  expect((await edit({ id, edits: [{ old: 'Testo.', new: 'Fine.' }] }, user)).meta.libraryTainted).toBeUndefined()
})

it('reads a page made of headings or blanks in one pass', () => {
  const many = '###### a\ntesto\n'.repeat(60_000)
  const blanks = `# a${' '.repeat(200_000)}b\n#${' '.repeat(200_000)}\n# c${' #'.repeat(100_000)}`
  const start = performance.now()
  missingParts(many, [{ asked: 'x', at: 'a' }])
  missingParts(blanks, [{ asked: 'x', at: 'a' }])
  expect(performance.now() - start).toBeLessThan(3000)
})
