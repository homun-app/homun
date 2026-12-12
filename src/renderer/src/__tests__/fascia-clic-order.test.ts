// FC2 (fase fascia-clic): le zone `-webkit-app-region` in Electron/Chromium
// seguono l'ordine di documento, NON lo z-index. La fila sospesa in alto a
// sinistra (`sidebar-toggle`, `top-new`, `top-search`, `SidebarAttentionGroup`)
// deve stare DOPO `<Chat`, `<TeamChat`, `<ApprovalsCenter`, `<PluginPanel` e
// il resto della colonna centrale in `App.tsx`: se sta prima, le fasce
// `drag-region` delle viste centrali la ricoprono e si mangiano i clic reali.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const APP_PATH = fileURLToPath(new URL('../App.tsx', import.meta.url))
const APP_SRC = readFileSync(APP_PATH, 'utf8')

describe('FC2: ordine di documento della fascia sospesa in App.tsx', () => {
  it('il blocco con data-testid="top-new" viene DOPO <Chat, <TeamChat, <ApprovalsCenter e <PluginPanel', () => {
    const posTopNew = APP_SRC.indexOf('data-testid="top-new"')
    const posChat = APP_SRC.indexOf('<Chat')
    const posTeamChat = APP_SRC.indexOf('<TeamChat')
    const posApprovals = APP_SRC.indexOf('<ApprovalsCenter')
    const posPlugin = APP_SRC.indexOf('<PluginPanel')

    expect(posTopNew, 'data-testid="top-new" presente').toBeGreaterThan(-1)
    expect(posChat, '<Chat presente').toBeGreaterThan(-1)
    expect(posTeamChat, '<TeamChat presente').toBeGreaterThan(-1)
    expect(posApprovals, '<ApprovalsCenter presente').toBeGreaterThan(-1)
    expect(posPlugin, '<PluginPanel presente').toBeGreaterThan(-1)

    expect(posTopNew, 'top-new dopo <Chat').toBeGreaterThan(posChat)
    expect(posTopNew, 'top-new dopo <TeamChat').toBeGreaterThan(posTeamChat)
    expect(posTopNew, 'top-new dopo <ApprovalsCenter').toBeGreaterThan(posApprovals)
    expect(posTopNew, 'top-new dopo <PluginPanel').toBeGreaterThan(posPlugin)
  })
})
