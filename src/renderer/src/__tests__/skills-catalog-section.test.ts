// Fase skill · catalogo (K2) → PL7 (fase plugin): la sezione «Sfoglia» vive
// nella PAGINA «Plugin» (segmento Skill) — il CATALOGO CURATO del repo
// (nessuna rete), categorie coi titoletti, filtri a pillola, ricerca dal
// campo in alto e righe con fonte e descrizione; l'ANTEPRIMA (CatalogPreview)
// resta un pezzo di SkillsWindow riusato dalla pagina. Senza DOM: si legge il
// sorgente; il comportamento VERO lo verifica la sonda sul DOM.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const WINDOW = fileURLToPath(new URL('../components/plugin/catalog-preview.tsx', import.meta.url))
const PANEL = fileURLToPath(new URL('../components/PluginPanel.tsx', import.meta.url))
const src = readFileSync(PANEL, 'utf8')
const preview = readFileSync(WINDOW, 'utf8')

/** Il blocco di un componente interno (dalla `function Nome` al successivo). */
function block(name: string): string {
  const start = src.indexOf(`function ${name}`)
  if (start < 0) throw new Error(`componente ${name} non trovato nei pezzi della skill (plugin/)`)
  const next = src.indexOf('\nfunction ', start + 10)
  return src.slice(start, next > 0 ? next : undefined)
}

describe('K2 → PL5: la sezione «Sfoglia» sta nella pagina Plugin (segmento Skill)', () => {
  it('sta DOPO le righe delle skill (libreria e plugin) nel segmento — «I tuoi», discreto in cima, poi il catalogo del mockup', () => {
    // fase design (DS4): il segmento è la sezione di sistema — il testid lo porta la prop testId di Section
    const atRows = src.indexOf('testId="plugin-skills"')
    const atCatalog = src.indexOf('testId="plugin-skills-catalog"')
    expect(atRows).toBeGreaterThan(0)
    expect(atCatalog).toBeGreaterThan(atRows)
  })

  it('NESSUN residuo dello Sfoglia dei marketplace (RPC, eventi, componenti)', () => {
    expect(src).not.toContain('skillsBrowse')
    expect(src).not.toContain('skills-browse')
    expect(src).not.toContain('BrowsePreview')
    expect(src).not.toContain('matchesSkillPackQuery')
    expect(src).not.toContain('skill-browse-search')
  })

  it('l\'elenco arriva dall\'RPC LOCALE skillsCatalog (il catalogo è nel repo: nessuna rete)', () => {
    expect(src).toContain('api.skillsCatalog()')
  })

  // mockup approvati (27 dicembre 2026): un elenco solo, con le categorie come
  // segmenti; l'ordine resta quello di SKILL_CATEGORIES (la funzione condivisa
  // del catalogo ordina per categoria, e il filtro sceglie quella da vedere)
  it('le voci in UN elenco: la categoria si sceglie coi segmenti, l\'ordine è quello di SKILL_CATEGORIES', () => {
    expect(src).toMatch(/SKILL_CATEGORIES/)
    expect(src).not.toContain('<Trans>Sfoglia</Trans>')
    expect(src).toMatch(/skillCatalogDescription\(entry, lang\)/)
    expect(src).toMatch(/searchSkillCatalog\(catalog \?\? \[\], query, lang\)/)
  })

  it('le categorie come SEGMENTI (il mockup): «Tutte» più una per categoria, con il nome accessibile «Categorie»', () => {
    expect(src).toMatch(/skillCatFilter === 'all'/)
    expect(src).toMatch(/testId="plugin-skill-filters"/)
    expect(src).toMatch(/label=\{t`Categorie`\}/)
    expect(src).toMatch(/label: t`Tutte`, testId: 'plugin-skill-category-all'/)
    expect(src).toMatch(/value: c, label: skillCategoryLabel\(c, lang\), testId: `plugin-skill-category-\$\{c\}`/)
    expect(src).not.toMatch(/FilterChipsScelta/)
  })

  it('la riga del catalogo ha «Aggiungi» (secondario) a destra, come il mockup; chi è già aggiunta lo dice in grigio, chi ha un aggiornamento lo dice e offre «Aggiorna»', () => {
    expect(src).toMatch(/testId=\{`plugin-catalog-\$\{entry\.id\}`\}/)
    expect(src).toMatch(/state === 'installed'[\s\S]{0,200}<Trans>Aggiunta<\/Trans>/)
    expect(src).toMatch(/state === 'update'[\s\S]{0,400}<Trans>Aggiornamento disponibile<\/Trans>/)
    expect(src).toMatch(/<Button variant="secondary" size="sm" aria-label=\{t`Aggiorna \$\{humanize\(entry\.id\)\}`\}><Trans>Aggiorna<\/Trans><\/Button>/)
    expect(src).toMatch(/<Button variant="secondary" size="sm" aria-label=\{t`Aggiungi \$\{humanize\(entry\.id\)\}`\}><Trans>Aggiungi<\/Trans><\/Button>/)
  })

  it('la ricerca in alto filtra ANCHE il catalogo, con la funzione condivisa del catalogo', () => {
    expect(src).toContain('searchSkillCatalog(catalog ?? [], query, lang)')
  })

  it('la riga: nome umanizzato, descrizione nella lingua, e i badge Aggiunta/Aggiornamento dalla funzione di stato', () => {
    expect(src).toMatch(/humanize\(entry\.id\)/)
    expect(src).toMatch(/skillCatalogInstallState\(entry, skills \?\? \[\]\)/)
    expect(src).toContain('<Trans>Aggiunta</Trans>')
    expect(src).toContain('<Trans>Aggiornamento disponibile</Trans>')
    expect(preview).toContain('data-testid="skills-catalog-preview-title"')
    expect(preview).toContain('<Trans>Aggiornamento disponibile</Trans>')
  })
})

describe('K2 → PL7: l\'anteprima della voce è un pezzo riusato dalla pagina', () => {
  it('CatalogPreview vive in plugin/catalog-preview.tsx e la pagina la apre dalla riga', () => {
    expect(preview).toMatch(/export function CatalogPreview/)
    expect(src).toMatch(/import \{ SkillEditor \} from '\.\/plugin\/skill-editor'/)
    expect(src).toMatch(/import \{ PluginDetail \} from '\.\/plugin\/plugin-detail'/)
    expect(src).toMatch(/import \{ CatalogPreview \} from '\.\/plugin\/catalog-preview'/)
    expect(src).toMatch(/<CatalogPreview/)
  })
})
