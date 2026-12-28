// What a request asks is said in plain words, the same in the centre, above the field and in the log, and never says less.
import './render-helper-install'
import { beforeAll, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { i18n } from '@lingui/core'
import { renderHtml, setStoreStateForRender, parseHtml, textOf } from './render-helper'
import { itCatalogEntries } from './po-helper'

const { ApprovalsCenter } = await import('../components/ApprovalsCenter')
const { phraseInWords, requestText, uiTextOfMetaTools } = await import('../lib/ui-text')
const { useStore } = await import('../store')
beforeAll(() => { i18n.load('it', itCatalogEntries()); i18n.activate('it') })

const URL = 'https://treni.example/cerca'
const meta = (url = URL): Record<string, unknown> => ({
  tool: 'browser_type', browser: { url }, squadId: 7,
  ui: { id: 'card.browserAsk', values: { tool: 'browser_type', target: 'element', element: 'textbox "button textbox"', url: URL, typed: 'yes', text: 'Torino', reasonKind: 'submit', field: 'Da' } }
})
const row = (over: object = {}): object => ({
  agentId: 'r', agentName: 'Ricerche', botId: 'r', botName: 'Ricerche', parentId: null, parentName: null, fromSubagent: false, squad: null,
  approvalId: 'x', entryId: 1, tool: 'browser_type', phrase: `browser_type su textbox "button textbox" in ${URL}`, category: 'sito-interattivo', why: 'revisore',
  when: Date.now(), isDraft: false, preview: { url: URL }, meta: meta(), ...over
})
const centre = (r: object): string => {
  setStoreStateForRender(useStore, { approvalsAll: [r], approvalsSnoozed: {}, approvalsView: 'richieste', agents: [], groups: [] } as never)
  return textOf(parseHtml(renderHtml(createElement(ApprovalsCenter))))
}

describe('the words of a request', () => {
  it('centre and chat say the same sentence, with the field, the address and the text', () => {
    const said = uiTextOfMetaTools(meta(), 'it')!
    expect(requestText(row() as never, 'it')).toBe(said)
    for (const fact of ['campo "button textbox"', URL, 'Torino']) expect(said).toContain(fact)
    const text = centre(row())
    expect(text).toContain(said)
    expect(text).toContain('Ricerche vuole scrivere in una pagina web')
    expect(text).not.toContain('browser_type')
  })

  it('the address of the page is there once when it is the one of the sentence, and twice when it is another', () => {
    const times = (text: string, what: string): number => text.split(what).length - 1
    expect(times(centre(row()), 'treni.example/cerca')).toBe(1)
    const other = centre(row({ preview: { url: 'https://treni.example' }, meta: meta('https://treni.example') }))
    expect(times(other, 'treni.example')).toBe(2)
  })

  it('a sentence of the log without structured text gets the name in words, and only the name', () => {
    const it_ = { lang: 'it' as const }
    expect(phraseInWords('run-command: usa credenziali: run-command', it_, 'run-command')).toBe('Comandi: usa credenziali: run-command')
    expect(phraseInWords('run-command: run-command richiede approvazione', it_, 'run-command')).toBe('Comandi richiede approvazione')
    expect(phraseInWords('run-command', it_, 'run-command')).toBe('Comandi')
    expect(phraseInWords('run-commands: x', it_, 'run-command')).toBe('run-commands: x')
    expect(phraseInWords('browser_type su textbox "Da" in x', it_, 'browser_type')).toBe('Scrivere nel browser del bot su campo "Da" in x')
    expect(phraseInWords('Aprire il sito', it_, '')).toBe('Aprire il sito')
  })
})
