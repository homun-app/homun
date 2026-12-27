// Fase 16c: le funzioni PURE del renderer — la prova «vale solo l'ultima»
// (model-probe), il modello della finestra Collega app (apps-view, ridotta
// dalla fase catalogo app ai soli server/plugin), le righe dell'Attività
// (activity-rows) e i filtri della Libreria (library-view). Il modello
// dell'elenco unico delle app sta in catalogo-app-view.test.ts.
import { beforeAll, describe, expect, it } from 'vitest'
import { i18n, type MessageDescriptor } from '@lingui/core'
import { nextModelProbe, EMPTY_MODEL_PROBE } from '../model-probe'
import { appsViewModel, botsLabelOf, serverRowStatus } from '../apps-view'
import { activityRows, activityGroups, activityOutcome, activitySide, activityFacts, durationWords } from '../activity-rows'
import { dayKeyOf } from '../activity-row'
import { libraryRows } from '../library-view'
import type { ConnectorInfo, GlobalActivityData } from '../../../../shared/types'

// ---- C3.4: vale solo l'ultima prova ----

describe('nextModelProbe (C3.4): vale solo l\'ultima prova', () => {
  it('la risposta di una revisione VECCHIA si scarta (una più recente è partita)', () => {
    let s = nextModelProbe(EMPTY_MODEL_PROBE, { type: 'start', revision: 1 }, 1)
    expect(s.probing).toBe(true)
    s = nextModelProbe(s, { type: 'start', revision: 2 }, 2)
    // arriva la risposta della prova 1: si scarta, resta probing
    s = nextModelProbe(s, { type: 'result', revision: 1, ok: true, models: ['a'] }, 2)
    expect(s.probing).toBe(true)
    expect(s.ok).toBeNull()
    // arriva la risposta della prova 2: si applica
    s = nextModelProbe(s, { type: 'result', revision: 2, ok: true, models: ['a', 'b'] }, 2)
    expect(s).toEqual({ probing: false, ok: true, models: ['a', 'b'], error: null })
  })

  it('reset torna allo stato iniziale; l\'errore porta il CODICE, mai testo grezzo', () => {
    let s = nextModelProbe(EMPTY_MODEL_PROBE, { type: 'start', revision: 7 }, 7)
    s = nextModelProbe(s, { type: 'result', revision: 7, ok: false, error: 'invalid-key' }, 7)
    expect(s.ok).toBe(false)
    expect(s.error).toBe('invalid-key')
    expect(nextModelProbe(s, { type: 'reset' }, 7)).toEqual(EMPTY_MODEL_PROBE)
  })
})

// ---- C4: appsViewModel (server e plugin di «Collegate») ----

describe('appsViewModel (C4, ridotta): le collegate uniscono server e plugin', () => {
  const agents = [
    { id: 'a1', name: 'Nina' }, { id: 'a2', name: 'Contabile' }, { id: 'a3', name: 'Ricercatore' }, { id: 'a4', name: 'Sesto' }
  ]

  it('le collegate uniscono server e plugin, coi nomi dei bot (max 2 + +N) e «Tutti i bot»', () => {
    const vm = appsViewModel({
      connectors: [],
      installed: {
        servers: [{ id: 'srv1', name: 'Registro X', enabledFor: ['a1', 'a2', 'a3', 'a4'] }, { id: 'srv2', name: 'Manuale', enabledFor: ['*'] }],
        plugins: [{ name: 'plug', marketplace: 'official', skills: [], servers: [] }]
      },
      agents, filter: 'all', query: '', lang: 'it'
    })
    expect(vm.connected).toHaveLength(3)
    const srv1 = vm.connected.find((r) => r.id === 'srv1')!
    expect(srv1.botsLabel).toEqual({ all: false, names: ['Nina', 'Contabile'], extra: 2 })
    expect(srv1.source).toBe('server')
    const srv2 = vm.connected.find((r) => r.id === 'srv2')!
    expect(srv2.botsLabel.all).toBe(true)
    expect(vm.connected.find((r) => r.id === 'plug')?.source).toBe('plugin')
  })

  it('la ricerca filtra le collegate per nome; botsLabelOf non inventa nomi', () => {
    const vm = appsViewModel({
      connectors: [],
      installed: { servers: [{ id: 'srv1', name: 'Registro X' }], plugins: [] },
      agents, filter: 'all', query: 'registro', lang: 'it'
    })
    expect(vm.connected.map((r) => r.id)).toEqual(['srv1'])
    expect(botsLabelOf(['a1', 'ghost'], agents)).toEqual({ all: false, names: ['Nina', 'ghost'], extra: 0 })
  })
})

// ---- C5: activityRows ----

describe('activityRows (C5)', () => {
  const data: GlobalActivityData = {
    tasks: [
      { id: 1, agentId: 'a1', title: 'Fatture ottobre', status: 'working', automatic: 0, createdAt: 100, updatedAt: 300, summary: null },
      { id: 2, agentId: 'a2', title: 'Pulizia report', status: 'needs_input', automatic: 0, createdAt: 100, updatedAt: 200, summary: null },
      { id: 3, agentId: 'a3', title: 'Rassegna stampa', status: 'done', automatic: 1, createdAt: 50, updatedAt: 150, summary: '3 link verificati e riassunti in una pagina' },
      { id: 4, agentId: 'a3', title: 'Avviso Bitcoin', status: 'failed', automatic: 1, createdAt: 40, updatedAt: 140, summary: null }
    ],
    runs: [
      { id: 10, routineId: 1, agentId: 'a2', title: 'Rassegna del mattino', startedAt: 500, endedAt: 600, outcome: 'ok', reason: null },
      { id: 11, routineId: 2, agentId: 'a2', title: 'Backup settimanale', startedAt: 700, endedAt: null, outcome: 'ok', reason: null },
      { id: 12, routineId: 3, agentId: 'a4', title: 'Avviso prezzo', startedAt: 800, endedAt: 850, outcome: 'failed', reason: 'credit' }
    ],
    waiting: ['a2']
  }

  it('l\'ordine: le attese in cima, poi chi lavora, poi il resto per data', () => {
    const rows = activityRows(data, 'all', '')
    // le attese: prima l\'attesa VIVA (adesso), poi il task needs_input
    expect(rows[0]!.kind).toBe('waiting')
    expect(rows[0]!.agentId).toBe('a2')
    expect(rows[1]!.key).toBe('task:2')
    // in corso: il run 11 (partito a 700) e il task 1 (toccati a 300)
    expect(rows[2]!.key).toBe('run:11')
    expect(rows[3]!.key).toBe('task:1')
    // poi per data desc: run:12 (850), run:10 (600), task:3 (150), task:4 (140)
    expect(rows.slice(4).map((r) => r.key)).toEqual(['run:12', 'run:10', 'task:3', 'task:4'])
  })

  it('«Da te» = task con automatic = 0 (anche needs_input, mai le routine)', () => {
    const rows = activityRows(data, 'mine', '')
    expect(rows.map((r) => r.key).sort()).toEqual(['task:1', 'task:2'])
  })

  it('«Routine» = le esecuzioni delle routine E i task automatici', () => {
    const rows = activityRows(data, 'routines', '')
    expect(rows.map((r) => r.key).sort()).toEqual(['run:10', 'run:11', 'run:12', 'task:3', 'task:4'])
  })

  it('«Non riusciti» = task e routine fallite, col motivo in CODICE', () => {
    const rows = activityRows(data, 'failed', '')
    expect(rows.map((r) => r.key).sort()).toEqual(['run:12', 'task:4'])
    expect(rows.find((r) => r.key === 'run:12')!.reason).toBe('credit')
    expect(rows.find((r) => r.key === 'task:4')!.status).toBe('failed')
  })

  it('la ricerca cerca nel titolo e nel summary', () => {
    expect(activityRows(data, 'all', 'bitcoin').map((r) => r.key)).toEqual(['task:4'])
    expect(activityRows(data, 'all', 'link verificati').map((r) => r.key)).toEqual(['task:3'])
    expect(activityRows(data, 'all', 'rassegn').map((r) => r.key)).toEqual(['run:10', 'task:3'])
  })
})

// ---- Attività (approved mockups of 27 December 2026): groups, outcome, side and facts of a row ----

describe('activityGroups, activityOutcome, activitySide, activityFacts', () => {
  // the messages are the source ones (the catalogs are fixed by whoever integrates)
  beforeAll(() => { i18n.load('it', {}); i18n.activate('it') })
  const t = (m: MessageDescriptor): string => i18n.t(m)
  // noon: the minutes and the hours before `now` never cross midnight
  const now = new Date().setHours(12, 0, 0, 0)
  const giorno = 86_400_000
  const minuto = 60_000
  const data: GlobalActivityData = {
    tasks: [
      { id: 1, agentId: 'a1', title: 'Confronto dei tre listini', status: 'done', automatic: 0, createdAt: now - 4 * minuto, updatedAt: now - minuto, summary: 'Per la farina conviene Rossi.' },
      { id: 2, agentId: 'a1', title: 'Preventivo', status: 'done', automatic: 0, createdAt: now - giorno - 5 * minuto, updatedAt: now - giorno, summary: null },
      { id: 3, agentId: 'a2', title: 'Riepilogo della posta', status: 'failed', automatic: 0, createdAt: now - 3 * minuto, updatedAt: now - 2 * minuto, summary: null },
      { id: 4, agentId: 'a2', title: 'Ordine per Rossi', status: 'working', automatic: 0, createdAt: now - 2 * minuto, updatedAt: now - minuto, summary: null },
      { id: 5, agentId: 'a1', title: 'Sollecito', status: 'failed', automatic: 0, createdAt: now - 9 * minuto, updatedAt: now - 8 * minuto, summary: null }
    ],
    runs: [
      { id: 10, routineId: 1, agentId: 'a3', title: 'Novità della settimana', startedAt: now - 10 * minuto, endedAt: now - 6 * minuto, outcome: 'ok', reason: null },
      { id: 11, routineId: 2, agentId: 'a3', title: 'Backup', startedAt: now - 20 * minuto, endedAt: null, outcome: 'ok', reason: null },
      { id: 12, routineId: 3, agentId: 'a4', title: 'Avviso prezzo', startedAt: now - 30 * minuto, endedAt: now - 25 * minuto, outcome: 'failed', reason: 'not-responding' },
      { id: 13, routineId: 4, agentId: 'a4', title: 'Controllo', startedAt: now - 40 * minuto, endedAt: now - 35 * minuto, outcome: 'failed', reason: 'unverified' }
    ],
    waiting: ['a5']
  }
  const rows = activityRows(data, 'all', '')
  const row = (key: string) => rows.find((r) => r.key === key)!

  it('i gruppi: «Aspetta te» e «In corso» in cima, poi ciò che è finito per giorno («Oggi», «Ieri»), senza i gruppi vuoti e senza il conteggio nel titolo', () => {
    const gruppi = activityGroups(rows, now)
    expect(gruppi.map((g) => g.key)).toEqual(['waiting', 'running', String(dayKeyOf(now)), String(dayKeyOf(now - giorno))])
    expect([i18n.t(gruppi[0]!.label as MessageDescriptor), i18n.t(gruppi[1]!.label as MessageDescriptor)]).toEqual(['Aspetta te', 'In corso'])
    expect(gruppi.slice(2).map((g) => (typeof g.label === 'string' ? g.label : i18n.t(g.label)))).toEqual(['Oggi', 'Ieri'])
    expect(gruppi[0]!.items.map((r) => r.key)).toEqual(['waiting:a5'])
    // in corso: il tocco più recente in cima
    expect(gruppi[1]!.items.map((r) => r.key)).toEqual(['task:4', 'run:11'])
    // oggi, dal più recente (l'ora in cui è finito): il task finito un minuto fa, il fallito, la routine, poi gli altri
    expect(gruppi[2]!.items.map((r) => r.key)).toEqual(['task:1', 'task:3', 'run:10', 'task:5', 'run:12', 'run:13'])
    expect(gruppi[3]!.items.map((r) => r.key)).toEqual(['task:2'])
    // senza attese né lavori in corso restano solo i giorni
    const fermi = rows.filter((r) => r.status !== 'waiting' && r.status !== 'running')
    expect(activityGroups(fermi, now).map((g) => g.key)).toEqual([String(dayKeyOf(now)), String(dayKeyOf(now - giorno))])
    expect(activityGroups([], now)).toEqual([])
  })

  it('l\'esito in parole: il colore dell\'attesa se aspetta te, rosso se non riuscito (col motivo in parole, mai il codice), grigio il resto; la durata solo se i dati la danno, il costo mai', () => {
    expect(activityOutcome(row('waiting:a5'), t, now)).toEqual({ text: 'Ha bisogno di te', tone: 'waiting' })
    expect(activityOutcome(row('task:4'), t, now)).toEqual({ text: 'Al lavoro', tone: 'muted' })
    expect(activityOutcome(row('run:11'), t, now)).toEqual({ text: 'Routine al lavoro', tone: 'muted' })
    expect(activityOutcome(row('task:1'), t, now)).toEqual({ text: 'Completato in 3 minuti', tone: 'muted' })
    expect(activityOutcome(row('run:10'), t, now)).toEqual({ text: 'Routine, completata', tone: 'muted' })
    expect(activityOutcome(row('task:3'), t, now)).toEqual({ text: 'Non riuscito', tone: 'destructive' })
    expect(activityOutcome(row('run:12'), t, now)).toEqual({ text: 'Non riuscito: il modello non risponde', tone: 'destructive' })
    expect(activityOutcome(row('run:13'), t, now)).toEqual({ text: 'Esito da verificare', tone: 'destructive' })
    const annullato = activityRows({ ...data, waiting: [], tasks: [{ ...data.tasks[0]!, status: 'cancelled' }], runs: [] }, 'all', '')[0]!
    expect(activityOutcome(annullato, t, now)).toEqual({ text: 'Annullato', tone: 'muted' })
    const chiesto = activityRows({ tasks: [], waiting: [], runs: [{ id: 1, routineId: 1, agentId: 'a', title: 'Alfa', startedAt: 1, endedAt: 2, outcome: 'input_requested', reason: null }] }, 'all', '')[0]!
    expect(activityOutcome(chiesto, t, now)).toEqual({ text: 'Ha chiesto il tuo intervento', tone: 'muted' })
  })

  it('a destra: chi aspetta te «adesso», chi lavora da quanto tempo, il resto l\'ora', () => {
    expect(activitySide(row('waiting:a5'), t, now)).toBe('adesso')
    expect(activitySide(row('run:11'), t, now)).toBe('20 min')
    expect(activitySide(row('task:4'), t, now)).toBe('2 min')
    expect(activitySide(row('task:1'), t, now)).toMatch(/^\d\d:\d\d$/)
    // chi lavora senza un inizio noto dice l'ora dell'ultimo tocco
    expect(activitySide({ ...row('run:11'), startedAt: 0 }, t, now)).toMatch(/^\d\d:\d\d$/)
  })

  it('i fatti della colonna: inizio e durata di ciò che è finito; solo l\'inizio di chi lavora; niente per chi aspetta; il costo non c\'è', () => {
    expect(activityFacts(row('task:1'), t, now)).toEqual([{ label: 'Inizio', value: expect.stringMatching(/^\d\d:\d\d$/) }, { label: 'Durata', value: '3 minuti' }])
    expect(activityFacts(row('run:10'), t, now).map((f) => f.label)).toEqual(['Inizio', 'Durata'])
    expect(activityFacts(row('task:1'), t, now)[1]!.value).toBe('3 minuti')
    expect(activityFacts(row('task:4'), t, now).map((f) => f.label)).toEqual(['Inizio'])
    expect(activityFacts(row('waiting:a5'), t, now)).toEqual([])
    // ieri: il giorno con l'ora
    expect(activityFacts(row('task:2'), t, now)[0]!.value).not.toMatch(/^\d\d:\d\d$/)
    // una durata sotto il minuto non si dice
    const breve = activityRows({ tasks: [{ ...data.tasks[0]!, createdAt: now - 30_000, updatedAt: now - 1000 }], runs: [], waiting: [] }, 'all', '')[0]!
    expect(activityFacts(breve, t, now).map((f) => f.label)).toEqual(['Inizio'])
    expect(activityOutcome(breve, t, now).text).toBe('Completato')
  })

  it('le durate in parole: un minuto, i minuti, un\'ora, le ore e i minuti; sotto un minuto niente', () => {
    expect(durationWords(null, t)).toBeNull()
    expect(durationWords(59_999, t)).toBeNull()
    expect(durationWords(60_000, t)).toBe('un minuto')
    expect(durationWords(4 * 60_000, t)).toBe('4 minuti')
    expect(durationWords(3_600_000, t)).toBe("un'ora")
    expect(durationWords(3_600_000 + 5 * 60_000, t)).toBe("un'ora e 5 minuti")
    expect(durationWords(2 * 3_600_000, t)).toBe('2 ore')
    expect(durationWords(2 * 3_600_000 + 30 * 60_000, t)).toBe('2 ore e 30 minuti')
    expect(durationWords(2 * 3_600_000 + 59 * 60_000, t)).toBe('2 ore e 59 minuti')
    expect(durationWords(3 * 3_600_000 - 30_000, t)).toBe('3 ore')
  })
})

// ---- C6: libraryRows ----

describe('libraryRows (C6): filtri e ordine (fissati in cima, poi updatedAt)', () => {
    const items = [
    { id: 'a', kind: 'document' as const, title: 'Doc vecchio', authorAgentId: 'a1', createdAt: 1, updatedAt: 10, pinned: false, tainted: false, currentVersion: 1, chartKind: null, fileName: null, fileSize: null, fileMime: null },
    { id: 'b', kind: 'chart' as const, title: 'Grafico fisso', authorAgentId: 'a2', createdAt: 1, updatedAt: 20, pinned: true, tainted: false, currentVersion: 1, chartKind: 'vega-lite' as const, fileName: null, fileSize: null, fileMime: null },
    { id: 'c', kind: 'file' as const, title: 'File nuovo', authorAgentId: 'a1', createdAt: 1, updatedAt: 30, pinned: false, tainted: true, currentVersion: 1, chartKind: null, fileName: 'f.xlsx', fileSize: 12, fileMime: null }
  ]
  it('fissati in cima, poi per updatedAt desc', () => {
    expect(libraryRows(items, '', '').map((i) => i.id)).toEqual(['b', 'c', 'a'])
  })
  it('filtro per bot (authorAgentId, client-side) e per tipo', () => {
    expect(libraryRows(items, 'a1', '').map((i) => i.id)).toEqual(['c', 'a'])
    expect(libraryRows(items, '', 'document').map((i) => i.id)).toEqual(['a'])
  })
})

// ---- fase mcp-setup (M6.1): lo stato VERO della riga di un server ----

describe('serverRowStatus (M6.1)', () => {
  const base = { id: 'x', name: 'X' }
  it('needsAuth → setup («Da completare»), mai «Connessa» a un server mai partito', () => {
    expect(serverRowStatus({ ...base, needsAuth: { kind: 'setup', keys: ['mattermost_host'] } })).toBe('setup')
    expect(serverRowStatus({ ...base, needsAuth: { kind: 'env', keys: ['K'] } })).toBe('setup')
  })
  it('needsReauth o errore dell\'ultima prova → reconnect', () => {
    expect(serverRowStatus({ ...base, needsReauth: true })).toBe('reconnect')
    expect(serverRowStatus({ ...base }, 'needs_auth')).toBe('reconnect')
    expect(serverRowStatus({ ...base }, 'error')).toBe('reconnect')
  })
  it('senza needsAuth e senza errore → connected (verde solo se davvero partito)', () => {
    expect(serverRowStatus({ ...base })).toBe('connected')
    expect(serverRowStatus({ ...base }, 'connected')).toBe('connected')
  })
})

it('keeps a past request for input separate from live waits and later successes', () => {
  const run = { routineId: 1, title: 'Alfa', agentId: 'a', reason: null }
  const data: GlobalActivityData = { tasks: [], waiting: [], runs: [
    { ...run, id: 1, startedAt: 1, endedAt: 2, outcome: 'input_requested' },
    { ...run, id: 2, startedAt: 3, endedAt: 4, outcome: 'ok' }
  ] }
  for (const filter of ['all', 'routines'] as const) {
    expect(activityRows(data, filter, 'Alfa')).toMatchObject([
      { key: 'run:2', status: 'done' },
      { key: 'run:1', status: 'input_requested', at: 2, title: 'Alfa', reason: null }
    ])
  }
  expect(activityRows(data, 'failed', '')).toEqual([])
  expect(activityRows(data, 'mine', '')).toEqual([])
})
