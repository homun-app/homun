// «Server personalizzato» (approved mockups of 27 December 2026): the actions
// of a server's row are WORDS — «Prova», «Modifica», «Elimina» — as secondary
// buttons; «Elimina» says it with the red word and asks before taking the
// server away (the first click asks, the second deletes: nothing that
// deletes gets easier than today). The outcome of the connection test is a
// tag in the row (green «N strumenti», red with the readable error) with the
// whole message in the tip. Removing a variable stays an icon with its tip.
// Guards on the source; the names of the servers and the clicks are tried by
// the probe on the real DOM.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const WIN_SRC = readFileSync(fileURLToPath(new URL('../components/plugin/manual-servers.tsx', import.meta.url)), 'utf8')

/** The ManualServers block (the list of the servers with the form), not the rest of the file. */
function manualServersBlock(): string {
  const start = WIN_SRC.indexOf('function ManualServers(')
  if (start < 0) throw new Error('ManualServers non trovata')
  return WIN_SRC.slice(start, WIN_SRC.indexOf('\nfunction ', start + 10) > 0 ? WIN_SRC.indexOf('\nfunction ', start + 10) : undefined)
}

describe('the actions of a server\'s row are the words of the mockup', () => {
  it('«Prova», «Modifica», «Elimina» as Button secondary (Elimina destructive): no icon-only buttons for them any more', () => {
    const block = manualServersBlock()
    for (const parola of ['<Trans>Prova</Trans>', '<Trans>Modifica</Trans>', '<Trans>Elimina</Trans>']) expect(block).toContain(parola)
    expect((block.match(/variant="secondary"/g) ?? []).length).toBeGreaterThanOrEqual(2)
    expect(block).toMatch(/variant="destructive"\s+size="sm"\s+data-testid="mcp-delete-button"/)
    expect(block).not.toMatch(/<IconButton|function IconButton/)
    expect(block).not.toMatch(/PlugZap|Pencil|Trash2/)
  })

  it('«Elimina» asks first: «Elimina davvero» takes the server away (mcpDelete), «Annulla» withdraws the question', () => {
    const block = manualServersBlock()
    expect(block).toMatch(/data-testid="mcp-delete-button"[^>]*onClick=\{\(\) => setConfirmDelete\(s\.id\)\}/)
    expect(block).toMatch(/<Trans>Elimina davvero<\/Trans>/)
    expect(block).toMatch(/data-testid="mcp-delete-confirm"[\s\S]{0,300}?api\.mcpDelete\(s\.id\)/)
    expect(block).toMatch(/data-testid="mcp-delete-cancel"/)
  })

  it('the buttons carry their translated name; «Prova» is disabled for the servers «da compilare» (they are not tested)', () => {
    const block = manualServersBlock()
    expect(block).toMatch(/data-testid="mcp-test-button"/)
    expect(block).toMatch(/disabled=\{!!s\.needsAuth\} data-testid="mcp-test-button"/)
    expect(block).toMatch(/data-testid="mcp-edit-button"/)
  })

  it('the outcome of the test is a TAG in the row (the catalog Tag: ok, error, muted while it runs), with the whole message in the tip', () => {
    const block = manualServersBlock()
    // the text of before («✓ N tool: …» / «✕ errore») is gone
    expect(block).not.toMatch(/✓/)
    expect(block).not.toMatch(/✕ \$\{/)
    const status = WIN_SRC.slice(WIN_SRC.indexOf('function RowTestStatus('), WIN_SRC.indexOf('\nfunction ', WIN_SRC.indexOf('function RowTestStatus(')))
    expect(status).not.toBe('')
    expect(status).toMatch(/<Tag tone=\{test\.pending \? 'muted' : test\.ok \? 'ok' : 'error'\}/)
    expect(status).toMatch(/title=\{tip\}/)
    expect(status).toMatch(/testId="mcp-row-status"/)
    expect(block).toMatch(/<RowTestStatus/)
  })

  it('same rule in the rest of the page: removing a variable is an ICON (the lucide X through the catalog Icon) with its tip, not a glyph ✕', () => {
    const block = manualServersBlock()
    expect(block).toMatch(/<Icon icon=\{X\} \/>/)
    expect(block).toMatch(/aria-label=\{t`Togli la variabile`\}/)
    expect(block).not.toMatch(/>\s*✕\s*<\/button>/)
  })
})
