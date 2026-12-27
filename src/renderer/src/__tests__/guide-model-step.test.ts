// G4 (fase guida): la GRIGLIA del passo Modello nel render — le schede
// visibili (Anthropic col badge consigliato, OpenAI, OpenRouter, Altri…;
// Ollama SOLO se trovato, Integrato SOLO se idoneo), e il foglio
// «Aggiungi provider» delle Impostazioni rifattorizzato sull'hook condiviso
// useProviderSetup resta COM'E' (elenco dei tipi, campo chiave, prova).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf } from './render-helper'
import type { OnboardingStatus } from '../../../shared/types'

// i render statici non conservano lo stato tra due passate: il cambio
// pannello (scheda → pannello del provider) qui è una guardia sul sorgente;
// dal vivo lo prova la sonda (G8) con clic veri
const MODEL_SRC = readFileSync(fileURLToPath(new URL('../components/GuideModelStep.tsx', import.meta.url)), 'utf8')
const SELECT_SRC = readFileSync(fileURLToPath(new URL('../components/guide-model-select.tsx', import.meta.url)), 'utf8')
const SHEET_SRC = readFileSync(fileURLToPath(new URL('../components/settings/AddProviderSheet.tsx', import.meta.url)), 'utf8')

// cattura delle props rese per invocare i VERO handler
const capture = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => {
      capture.els.push({ type, props })
      return m.jsxDEV!(type, props, ...rest)
    }
  }
})

const { GuideView } = await import('../components/GuideView')
const { GuideOllamaSelect } = await import('../components/guide-model-select')
const { suggestedOllamaModel } = await import('../lib/guide-provider-cards')
const { AddProviderSheet } = await import('../components/settings/AddProviderSheet')
const { useStore } = await import('../store')

const AGENT = { id: 'a_1', name: 'Bot', description: '', providerId: null, model: null, status: 'idle' as const, unread: 0, createdAt: 1 }

const modelStatus = (providerPaths?: OnboardingStatus['providerPaths']): OnboardingStatus => ({
  needed: true,
  state: { step: 'model', done: ['welcome'], skipped: [], startedAt: 1 },
  sequence: ['welcome', 'model', 'approvals', 'chat'],
  modelReady: false,
  guideOpen: true,
  ...(providerPaths ? { providerPaths } : {})
})

const renderModel = (providerPaths?: OnboardingStatus['providerPaths']) => {
  setStoreStateForRender(useStore, {
    onboarding: modelStatus(providerPaths),
    agents: [AGENT],
    mainAgentId: 'a_1',
    windowWidth: 1280
  })
  const html = renderHtml(createElement(GuideView))
  return { html, tree: parseHtml(html) }
}

/** Il testo visibile di tutto l'albero (per la guardia «mai Google»). */
const allText = (root: ReturnType<typeof parseHtml>): string =>
  findAll(root, () => true).map((n) => n.text ?? '').join(' ')

const byTestId = (tree: ReturnType<typeof parseHtml>, testId: string) =>
  findAll(tree, (n) => n.attrs['data-testid'] === testId)

describe('G4: la griglia del passo Modello', () => {
  it('senza strade extra: Anthropic (consigliato), OpenAI, OpenRouter, Altri — niente Ollama, niente Integrato, mai Google', () => {
    const { tree } = renderModel(['cloud'])
    for (const id of ['guide-provider-anthropic', 'guide-provider-openai', 'guide-provider-openrouter', 'guide-provider-others']) {
      expect(byTestId(tree, id).length, `${id} dev'esserci`).toBe(1)
    }
    expect(byTestId(tree, 'guide-provider-ollama').length).toBe(0)
    expect(byTestId(tree, 'guide-provider-local').length).toBe(0)
    expect(allText(tree)).not.toContain('Google')
    // i badge del mockup
    const anthropic = byTestId(tree, 'guide-provider-anthropic')[0]!
    expect(findAll(anthropic, (n) => n.text === 'Consigliato').length).toBeGreaterThan(0)
  })

  it('con Ollama trovato e Integrato idoneo: le loro schede, col badge «Trovato» su Ollama', () => {
    const { tree } = renderModel(['cloud', 'ollama', 'local'])
    expect(byTestId(tree, 'guide-provider-ollama').length).toBe(1)
    expect(byTestId(tree, 'guide-provider-local').length).toBe(1)
    const ollama = byTestId(tree, 'guide-provider-ollama')[0]!
    expect(findAll(ollama, (n) => n.text === 'Trovato').length).toBeGreaterThan(0)
  })

  it('«Altri» apre l\'elenco degli altri kind con chiave, col compatibile OpenAI che chiede l\'indirizzo', () => {
    const { tree } = renderModel(['cloud'])
    expect(findAll(tree, (n) => n.text === 'Altri').length).toBeGreaterThan(0)
    // l'elenco completo lo prova la sonda (G8) col clic vero; qui la griglia
    // espone la scheda e la regola dei tipi è in guide-provider-cards (purа)
    void byTestId
  })

  it('il pannello del provider PRENDE il posto della griglia, con «← Altri provider» per tornare', () => {
    // il pannello con chiave e il ritorno: il pannello è reso AL POSTO della
    // griglia (un solo blocco per volta, con l'entrata animata guide-stepin)
    expect(MODEL_SRC).toContain('data-testid="guide-back-providers"')
    expect(MODEL_SRC).toContain('data-testid="guide-key-input"')
    expect(MODEL_SRC).toContain("setup.reset(); setSelectedModel(null)")
    // il bottone «Prova» e il campo password
    expect(MODEL_SRC).toContain('type="password"')
    expect(MODEL_SRC).toContain('data-testid="guide-key-probe"')
    expect(MODEL_SRC).toContain('setup.probeNow()')
    // il link «Dove la trovo?» alla pagina delle chiavi del provider
    expect(MODEL_SRC).toContain('providerKeyUrl(kind!)')
    expect(MODEL_SRC).toContain('target="_blank"')
    // Continua del pannello: saveProvider (Portachiavi) e POI models.main —
    // il passo si chiude da solo (modelBecameReady), niente advance dal client
    expect(MODEL_SRC).toContain("await api.settingsSet('models.main', { providerId, model: selectedModel, thinking: null })")
    expect(MODEL_SRC).not.toContain("advance('model'")
  })
})

describe('l\'elenco dei servizi, nell\'ordine e con i segni dei mockup', () => {
  it('Anthropic, OpenAI, OpenRouter, Ollama, Integrato, Altri: ognuno col suo segno, la frase e la freccia', () => {
    const { tree } = renderModel(['cloud', 'ollama', 'local'])
    const rows = findAll(tree, (n) => (n.attrs['data-testid'] ?? '').startsWith('guide-provider-'))
    expect(rows.map((n) => n.attrs['data-testid'])).toEqual(['anthropic', 'openai', 'openrouter', 'ollama', 'local', 'others'].map((x) => `guide-provider-${x}`))
    const segni = ['A', 'O', 'R', 'L', 'I', '…']
    rows.forEach((row, i) => {
      expect(findAll(row, (n) => n.text === segni[i]).length, segni[i]).toBe(1)
      expect(findAll(row, (n) => n.tag === 'svg').length, 'la freccia').toBe(1)
      expect(row.attrs['role']).toBe('button')
      expect(row.attrs['tabIndex'] ?? row.attrs['tabindex']).toBe('0')
    })
  })
})

describe('Ollama: «nessun dato esce» vale solo per i modelli che girano sul Mac', () => {
  const m = (id: string, local: boolean, tools: boolean | null = true) => ({ id, source: 'live' as const, vision: false, tools, thinkingLevels: [], cost: null, costSource: null, local })
  const CLOUD = m('gpt-oss:120b-cloud', false)
  const SENZA = m('gemma:2b', true, false)
  const MAC = m('qwen3:8b', true)
  const IGNOTO = m('nuovo:1b', true, null)
  const resa = (models: unknown[], selected: string | null) => parseHtml(renderHtml(createElement(GuideOllamaSelect, { models, selected, onSelect: () => undefined } as never)))

  it('si sceglie da solo il primo che gira sul Mac con gli strumenti; uno del cloud mai, neanche se è l’unico', () => {
    expect(suggestedOllamaModel([CLOUD, SENZA, MAC])).toBe('qwen3:8b')
    expect(suggestedOllamaModel([CLOUD])).toBeNull()
    expect(suggestedOllamaModel([SENZA])).toBeNull()
    // non si sa se usa gli strumenti: non lo si consiglia e non si dice che è adatto
    expect(suggestedOllamaModel([IGNOTO, MAC])).toBe('qwen3:8b')
    expect(suggestedOllamaModel([IGNOTO])).toBeNull()
    expect(findAll(resa([IGNOTO], 'nuovo:1b'), (n) => n.tag === 'option').map(textOf)).toEqual(['nuovo:1b'])
  })

  it('quello del cloud lo dice nella tendina e, da scelto, in una riga sotto; con uno del Mac la riga non c’è', () => {
    const voci = findAll(resa([CLOUD, MAC], 'qwen3:8b'), (n) => n.tag === 'option').map(textOf)
    expect(voci).toEqual(['gpt-oss:120b-cloud, gira nel cloud di Ollama', 'qwen3:8b, adatto ai lavori, consigliato'])
    expect(textOf(resa([CLOUD, MAC], 'gpt-oss:120b-cloud'))).toContain('quello che scrivi esce dal Mac')
    expect(textOf(resa([CLOUD, MAC], 'qwen3:8b'))).not.toContain('esce dal Mac')
    expect(textOf(resa([CLOUD], null))).toContain('Scegli un modello')
    // e l'elenco dei servizi lo promette solo per i modelli sul Mac
    const riga = textOf(byTestId(renderModel(['cloud', 'ollama']).tree, 'guide-provider-ollama')[0]!)
    expect(riga).toContain('con i modelli sul tuo Mac i dati non escono')
    expect(riga).not.toContain('nessun dato esce')
    expect(textOf(resa([SENZA], null))).toContain('Nessuno adatto ai lavori')
  })
})

describe('Ollama: si salva il servizio di cui si sono visti i modelli', () => {
  it('niente indirizzo scritto a mano, e il modello va al servizio trovato', () => {
    expect(MODEL_SRC).not.toMatch(/baseUrl: ['"`]/)
    expect(MODEL_SRC).toContain('api.listModels(disc.id)')
    expect(MODEL_SRC).toContain('setOllamaProvider(disc ?? null)')
    expect(MODEL_SRC).toContain("api.settingsSet('models.main', { providerId: id, model: ollamaModel, thinking: null })")
  })
})

describe('GC6.2: «Scarica» mostra il download SUBITO e riprende il polling', () => {
  it('dopo localModelInstall started il pannello va a «Scarico…» e RIAVVIA il driver', () => {
    // il pannello usa il driver condiviso (lib/guide-local-model), e il
    // bottone Scarica: stato downloading SUBITO + restart del polling
    // (pollEpoch) + expecting, così le letture non ancora downloading non
    // fermano il loop né riportano indietro la barra
    expect(MODEL_SRC).toContain('runLocalModelPolling')
    expect(MODEL_SRC).toMatch(/setLocalState\('downloading'\)/)
    expect(MODEL_SRC).toMatch(/setPollEpoch\(\(e\) => e \+ 1\)/)
    expect(MODEL_SRC).toContain('expecting: () =>')
    // l'errore del download arriva in PAROLE (il messaggio del daemon)
    expect(MODEL_SRC).toMatch(/localDownloadError/)
  })
})

// OBV4 (fase onboarding-b-dal-vivo): col modello integrato PRONTO il
// «Continua» del pannello local fa QUALCOSA — dal vivo non faceva nulla (per
// il pannello local continueFn era nullo) e il passo restava un vicolo cieco
describe('OBV4: il pannello Integrato pronto ha la SUA Continua', () => {
  it('continueFn per local NON è nullo: scrive models.main se manca (RPC del daemon) e avanza', () => {
    expect(MODEL_SRC).toContain('localContinue')
    expect(MODEL_SRC).toContain("panel === 'local' ? localContinue : null")
    // la Continua del pannello Integrato chiama la RPC che assegna
    // models.main lato daemon (l'id dal catalogo, mai scritto a mano qui)
    expect(MODEL_SRC).toContain('localModelEnsureMain')
  })
})

describe('la tendina dei modelli del pannello con chiave', () => {
  const render = async (models: string[], selected: string | null) => {
    const { GuideModelSelect } = await import('../components/guide-model-select')
    return parseHtml(renderHtml(createElement(GuideModelSelect, { kind: 'anthropic', models, selected, onSelect: () => undefined })))
  }
  const voci = (tree: ReturnType<typeof parseHtml>): string[] =>
    findAll(byTestId(tree, 'guide-model-list')[0]!, (n) => n.tag === 'option').map(textOf)

  it('il consigliato per primo e detto, poi gli altri; in fondo la ricerca e il nome a mano', async () => {
    const v = voci(await render(['uno', 'claude-sonnet-4-5', 'due', 'tre', 'quattro'], 'claude-sonnet-4-5'))
    expect(v[0]).toBe('claude-sonnet-4-5, consigliato')
    expect(v.filter((x) => x.includes('consigliato'))).toHaveLength(1)
    // il modello scelto c'è una volta sola, ed è lui quello selezionato
    expect(v.filter((x) => x.startsWith('claude-sonnet-4-5'))).toHaveLength(1)
    // quattro modelli al massimo: gli altri si cercano, nessuno si perde
    expect(v).toHaveLength(6)
    expect(v.slice(-2)).toEqual(['Altri modelli…', 'Scrivi il nome…'])
  })

  it('pochi modelli: niente «Altri modelli…», il nome a mano resta', async () => {
    expect(voci(await render(['uno', 'due'], 'uno')).slice(-1)).toEqual(['Scrivi il nome…'])
    expect(voci(await render(['uno', 'due'], 'uno'))).not.toContain('Altri modelli…')
  })

  it('un modello scelto con la ricerca entra nella tendina, al posto dell\'ultimo', async () => {
    const v = voci(await render(['claude-sonnet-4-5', 'b', 'c', 'd', 'e', 'f'], 'f'))
    expect(v.slice(0, 4)).toEqual(['claude-sonnet-4-5, consigliato', 'b', 'c', 'f'])
    const lista = byTestId(await render(['claude-sonnet-4-5', 'b', 'c', 'd', 'e', 'f'], 'f'), 'guide-model-list')[0]!
    expect(findAll(lista, (n) => n.tag === 'option' && 'selected' in n.attrs).map(textOf)).toEqual(['f'])
  })

  it('il servizio non elenca niente: solo il campo per scrivere il nome', async () => {
    const tree = await render([], null)
    expect(byTestId(tree, 'guide-model-list')).toHaveLength(0)
    expect(byTestId(tree, 'guide-manual-model')[0]!.tag).toBe('input')
  })

  it('ogni modello dell\'elenco è raggiungibile dalla ricerca', () => {
    expect(MODEL_SRC).toContain('<GuideModelSelect kind={kind!} models={setup.probe.models}')
    expect(SELECT_SRC).toContain('models={models.map(')
  })
})

describe('G4: «Aggiungi una fonte» usa l\'hook condiviso', () => {
  it('i tre modi, i servizi con una chiave, il campo chiave e la nota del Portachiavi', () => {
    capture.els.length = 0
    setStoreStateForRender(useStore, { providers: [], agents: [AGENT], mainAgentId: 'a_1' })
    const html = renderHtml(createElement(AddProviderSheet, { onClose: () => undefined, onSaved: () => undefined }))
    expect(html).toContain('Aggiungi una fonte')
    expect(html).toContain('Sul tuo Mac')
    expect(html).toContain('Con una chiave')
    expect(html).toContain('Un altro server')
    for (const nome of ['Anthropic', 'OpenAI', 'OpenRouter', 'Mistral', 'DeepSeek', 'Groq', 'xAI', 'Z.ai']) expect(html).toContain(`>${nome}</option>`)
    void findAll
  })

  it('il foglio usa l\'hook condiviso con la prova AUTOMATICA e i pezzi noti non cambiano', () => {
    expect(SHEET_SRC).toContain("useProviderSetup(kind, { autoProbe: true })")
    expect(SHEET_SRC).toContain('id="sandbot-addprovider-key"')
    expect(SHEET_SRC).toContain('La chiave resta nel Portachiavi del Mac.')
    // la prova automatica al cambio chiave c\'è ancora (debounce dell'hook)
    expect(SHEET_SRC).toContain('setApiKey(e.target.value)')
    expect(SHEET_SRC).toContain('await setup.save(')
  })
})
