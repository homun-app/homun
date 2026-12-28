// The folders of a bot in its page of Settings: what is shown, how one is taken away, the empty state,
// the refusal of the daemon, and no hand-made style (its ceiling is zero).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, parseHtml, findAll, textOf, accessibleName, type HtmlNode } from './render-helper'
import { violazioniDi } from '../../../__tests__/guardie/tetto-regole'
import type { BotFoldersProps } from '../components/BotFolders'

const { FolderRows, createFolderSession } = await import('../components/BotFolders')

const FOLDERS: NonNullable<BotFoldersProps['folders']> = [
  { path: '/Users/test/Documenti/Fatture', name: 'Fatture', shortPath: '~/Documenti/Fatture', mode: 'read', addedAt: 1 },
  { path: '/Users/test/Projects/competitoor', name: 'competitoor', shortPath: '~/Projects/competitoor', mode: 'write', addedAt: 2 }
]
const noop = (): void => undefined
const render = (props: Partial<BotFoldersProps>): HtmlNode => parseHtml(renderHtml(createElement(FolderRows, { folders: null, onLink: noop, onRemove: noop, onMode: noop, ...props })))
const byTestid = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
/** Il testo delle <option> scelte (React segna il selected del <select value>). */
const selectedOf = (select: HtmlNode): string[] => findAll(select, (n) => n.tag === 'option' && 'selected' in n.attrs).map(textOf)

describe('CM1: la sezione «Cartelle» della pagina del bot', () => {
  it('due cartelle: due righe con nome, percorso abbreviato e il permesso scelto (una in lettura, una in scrittura)', () => {
    const tree = render({ folders: FOLDERS })
    const rows = byTestid(tree, 'bot-folder')
    expect(rows).toHaveLength(2)
    for (const [i, f] of FOLDERS.entries()) {
      const t = textOf(rows[i]!)
      for (const piece of [f.name, f.shortPath, 'Solo lettura', 'Lettura e scrittura']) expect(t, piece).toContain(piece)
    }
    const modes = byTestid(tree, 'bot-folder-mode')
    expect(modes.map((m) => m.tag)).toEqual(['select', 'select'])
    expect(selectedOf(modes[0]!)).toEqual(['Solo lettura'])
    expect(selectedOf(modes[1]!)).toEqual(['Lettura e scrittura'])
    // il nome accessibile del permesso dice a quale cartella si riferisce
    expect(accessibleName(modes[0]!)).toBe('Il permesso su Fatture')
  })

  it('«togli» è un bottone SOLO ICONA, con l’aria-label che nomina la cartella', () => {
    const tree = render({ folders: FOLDERS })
    const removes = byTestid(tree, 'bot-folder-remove')
    expect(removes).toHaveLength(2)
    for (const [i, r] of removes.entries()) {
      expect(r.tag).toBe('button')
      expect(textOf(r)).toBe('') // nessun testo: solo l'icona
      expect(findAll(r, (n) => n.tag === 'svg')).toHaveLength(1)
      expect(accessibleName(r)).toBe(`Togli ${FOLDERS[i]!.name}`)
    }
  })

  it('«Collega una cartella» è il bottone dell’intestazione, sempre presente (anche a sezione vuota)', () => {
    const con = byTestid(render({ folders: FOLDERS }), 'bot-folder-add')
    const senza = byTestid(render({ folders: [] }), 'bot-folder-add')
    for (const b of [con[0]!, senza[0]!]) {
      expect(b.tag).toBe('button')
      expect(textOf(b)).toBe('Collega una cartella')
    }
  })

  it('senza cartelle dice che cosa vuol dire, senza righe né permessi', () => {
    const tree = render({ folders: [] })
    expect(byTestid(tree, 'bot-folder')).toEqual([])
    expect(byTestid(tree, 'bot-folder-mode')).toEqual([])
    expect(textOf(tree)).toContain('Senza cartelle, il bot non cerca né legge i file del Mac.')
  })

  it('null = sta caricando; il rifiuto del daemon si mostra com’è, in rosso', () => {
    expect('disabled' in byTestid(render({ folders: null }), 'bot-folder-add')[0]!.attrs).toBe(true)
    const tree = render({ folders: [], error: '«~/.ssh» è una zona privata (chiavi, password, profili del browser, posta): resta chiusa anche dentro una cartella collegata.' })
    const err = byTestid(tree, 'bot-folder-error')[0]!
    expect(textOf(err)).toMatch(/^«~\/\.ssh» è una zona privata/)
    expect((err.attrs.class ?? '').split(/\s+/)).toContain('text-destructive')
    // senza rifiuto niente riga d’errore
    expect(byTestid(render({ folders: FOLDERS }), 'bot-folder-error')).toEqual([])
  })

  it('SOLO catalogo ui/: in BotFolders.tsx nessun tag a mano e nessuna classe visiva (il tetto non sale)', () => {
    const src = readFileSync(fileURLToPath(new URL('../components/BotFolders.tsx', import.meta.url)), 'utf8')
    expect(violazioniDi(src)).toBe(0)
    expect(src).toMatch(/from '\.\/ui\/button'/)
    expect(src).not.toMatch(/className="[^"]*size-/)
  })
})

describe('folder settings lifecycle', () => {
  const mock = () => ({
    listAgentFolders: vi.fn(async (_id: string) => FOLDERS),
    pickFolder: vi.fn(async (): Promise<string | null> => null),
    addAgentFolder: vi.fn(async () => FOLDERS[0]!),
    removeAgentFolder: vi.fn(async () => ({ ok: true as const })),
    setAgentFolderMode: vi.fn(async () => FOLDERS[0]!)
  })

  it('distinguishes an unavailable list from loading and confirmed empty', () => {
    const tree = render({ folders: null, unavailable: true, onRetry: noop })
    expect(textOf(tree)).toContain('Impossibile verificare le cartelle collegate.')
    expect(byTestid(tree, 'bot-folders-retry')[0]?.tag).toBe('button')
    expect(byTestid(tree, 'bot-folder-add')).toHaveLength(0)
  })

  it('retries only the read and preserves the failed change notice', async () => {
    const client = mock()
    const publish = vi.fn()
    const session = createFolderSession('A', client, publish)
    client.listAgentFolders.mockRejectedValueOnce(new Error('offline'))
    await session.refresh()
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ unavailable: true, folders: null }))
    await session.refresh()
    client.removeAgentFolder.mockRejectedValueOnce(new Error("Error invoking remote method 'agent-folders:remove': Error: Not confirmed"))
    client.listAgentFolders.mockRejectedValueOnce(new Error('offline'))
    await session.remove('path')
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ unavailable: true, folders: null, error: 'Not confirmed' }))
    await session.refresh()
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ unavailable: false, folders: FOLDERS, error: 'Not confirmed' }))
    expect(client.removeAgentFolder).toHaveBeenCalledTimes(1)
  })

  it('drops late picker results and overlapping edits even if the same bot reopens', async () => {
    const client = mock()
    const publish = vi.fn()
    const first = createFolderSession('A', client, publish)
    await first.refresh()
    client.pickFolder.mockResolvedValueOnce('picked')
    const pending = first.link()
    const duplicate = first.remove('path')
    first.close()
    await duplicate
    await createFolderSession('A', client, publish).refresh()
    await pending
    expect(client.addAgentFolder).not.toHaveBeenCalled()
    expect(client.removeAgentFolder).not.toHaveBeenCalled()
  })

  it('drops a pending refresh when the bot changes', async () => {
    const client = mock()
    const publish = vi.fn()
    const first = createFolderSession('A', client, publish)
    await first.refresh()
    const pending = first.remove('path')
    await Promise.resolve()
    first.close()
    publish.mockClear()
    await pending
    expect(publish).not.toHaveBeenCalled()
  })
})
