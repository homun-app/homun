// Fase 16c correzioni (R7) + fase barra-ordine (BC1/BC2/BC4): sotto
// AUTO_HIDE_BELOW la barra è un cassetto sovrapposto ('drawer', 0 px), e da
// chiusa nella fascia alta ci sono il bottone sempre abilitato, Nuovo, Cerca
// e il gruppo di attenzione; ⌘, apre le Impostazioni.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { layoutFor, AUTO_HIDE_BELOW } from '../layout'

const SIDEBAR = readFileSync(fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url)), 'utf8')
const APP = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8')

describe('BC1/BC4 — sotto AUTO_HIDE_BELOW la barra è un cassetto (parte pura)', () => {
  it('a 900 px la barra è drawer (0 px) anche con la preferenza APERTA', () => {
    const r = layoutFor({ windowWidth: 900, sidebarCollapsedByUser: false, sidebarWidthPref: 300, panelOpen: false, panelTab: null })
    expect(r.sidebar).toBe('drawer')
    expect(r.sidebarWidth).toBe(0)
    expect(AUTO_HIDE_BELOW).toBe(1000)
  })
})

describe('BC2/BC4 — fascia in alto e cassetto al posto della rotaia (guardia sul codice)', () => {
  it('la rotaia (CollapsedColumn, rail-*) è sparita; la fascia in alto ha bottone, Nuovo, Cerca e gruppo di attenzione', () => {
    expect(SIDEBAR).not.toContain('function CollapsedColumn')
    expect(SIDEBAR).not.toContain('data-testid="rail-')
    expect(APP).toContain('<SidebarToggleButton layout={layout} />')
    expect(APP).toContain('data-testid="top-new"')
    expect(APP).toContain('data-testid="top-search"')
    expect(APP).toContain('<SidebarAttentionGroup layout={layout} />')
  })

  it('niente più ricerca sospesa a parte: Cerca apre la sua finestra, dalla fascia in alto e dalla barra', () => {
    expect(APP).toContain('openSidebarFor(layout, true)')
    expect(SIDEBAR).toContain('{searchOpen && <SearchDialog')
    expect(SIDEBAR, 'nella barra non resta nessun campo di ricerca').not.toMatch(/<(Input|SearchField)\b/)
  })

  it('il nome e le Impostazioni restano in fondo alla barra (aperta e cassetto); la vecchia voce «Allarga la barra» è sparita', () => {
    expect(SIDEBAR).toContain('<AccountRow />')
    expect(SIDEBAR).not.toContain('Allarga la barra')
    expect(SIDEBAR).toContain('export function SidebarToggleButton')
  })

  it('la finestra «Nuovo» si apre anche a barra chiusa (render fuori da <aside>); la squadra non nasce da un dialogo', () => {
    const tail = SIDEBAR.slice(SIDEBAR.indexOf('export function Sidebar({ layout'))
    expect(tail).toContain('{newBotOpen && <NewBotDialog')
    expect(tail).not.toContain('NewTeamDialog')
  })

  it('⌘, apre le Impostazioni (standard macOS; nessun menu Electron: scorciatoia nel renderer)', () => {
    expect(APP).toContain("e.metaKey && e.key === ','")
    expect(APP).toContain('setSettingsOpen(true)')
  })
})
