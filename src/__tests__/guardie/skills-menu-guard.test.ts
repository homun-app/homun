// Skill e app collegate hanno una casa sola, la pagina Plugin: né la barra né il suo
// fondo le riaprono da un'altra parte. In fondo alla barra ci sono il nome di chi usa
// Homun e le Impostazioni, senza menu (mockup approvati il 27 dicembre 2026). Il
// collegamento del pannello del bot (RightPanel) RESTA. Senza DOM: si legge il sorgente,
// come le altre guardie del renderer.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SIDEBAR = fileURLToPath(new URL('../../renderer/src/components/Sidebar.tsx', import.meta.url))

/** Il fondo della barra: tutta la funzione AccountRow. */
function accountRow(): string {
  const m = /\nfunction AccountRow\(\) \{[\s\S]*?\n\}\n/.exec(readFileSync(SIDEBAR, 'utf8'))
  if (!m) throw new Error('AccountRow non trovata in Sidebar.tsx')
  return m[0]
}

describe("B1 → PL1: «Skill» non sta in fondo alla barra: la casa è la pagina Plugin", () => {
  it('il fondo della barra non ha «Skill» né «Collega app»: aprono la pagina Plugin', () => {
    const menu = accountRow()
    expect(menu).not.toContain('<Trans>Skill</Trans>')
    expect(menu).not.toContain('<Trans>Collega app</Trans>')
    expect(menu).not.toContain('data-testid="menu-skills"')
    expect(menu).not.toContain('setSkillsOpen')
  })

  it('la pagina Plugin ha il segmento Skill e riusa l\'editor delle skill (plugin/)', () => {
    const panel = readFileSync(fileURLToPath(new URL('../../renderer/src/components/PluginPanel.tsx', import.meta.url)), 'utf8')
    expect(panel).toMatch(/seg === 'skills'/)
    expect(panel).toMatch(/import \{ SkillEditor \} from '\.\/plugin\/skill-editor'/)
    // il rimando del pannello del bot filtra sul bot (skillsFilterAgent)
    const right = readFileSync(fileURLToPath(new URL('../../renderer/src/components/RightPanel.tsx', import.meta.url)), 'utf8')
    expect(right).toMatch(/setSkillsFilterAgent\(activeId\); openPlugin\(\{ kind: 'segment', seg: 'skills'/)
  })

  it("nella barra (larga e rotaia) non c'è più il bottone Skill", () => {
    const src = readFileSync(SIDEBAR, 'utf8')
    // il testid dei bottoni rimossi (barra larga e rotaia lo condividevano)
    expect(src).not.toContain('sidebar-skills')
    // e non resta nessun <Sparkles /> fuori dal menu: l'icona del bottone
    expect(src).not.toMatch(/<Sparkles\b/)
  })

  it('il fondo è UNO solo, e apre una cosa sola: le Impostazioni', () => {
    const src = readFileSync(SIDEBAR, 'utf8')
    expect((src.match(/function AccountRow\(/g) ?? []).length).toBe(1)
    expect((src.match(/<AccountRow \/>/g) ?? []).length).toBe(1)
    const row = accountRow()
    expect(row).not.toMatch(/DropdownMenu/)
    expect(row.match(/onClick=/g)).toHaveLength(1)
    expect(row).toContain('setSettingsOpen(true)')
  })
})
