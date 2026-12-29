// Fase comandi leggibili (C3–C7): il modello puro della riga — lib/activity-row.
// È quello che la scheda Comandi e il gruppo Comandi del Riepilogo leggono
// entrambi: titolo a parole, stato, chi l'ha fatto, i giorni.
import { describe, expect, it } from 'vitest'
import { i18n, type MessageDescriptor } from '@lingui/core'
import { activityBy, activityDayGroups, activityRowModel, activityRowState, activityStateLabel, activityStateTone, activityStateWord, activityTitle, activityTitleText, dayKeyOf, fileNameOf, isActivityError } from '../activity-row'
import type { ActivityItem } from '../../../../shared/types'
import { enCatalogEntries, itCatalogEntries } from '../../__tests__/po-helper'

let n = 0
const item = (over: Partial<ActivityItem> = {}): ActivityItem => ({
  id: `it-${++n}`,
  source: 'shell',
  agentId: 'bot',
  agentName: 'Bot',
  actor: 'bot',
  kind: 'shell',
  text: 'echo ciao',
  description: null,
  status: 'done',
  exitCode: 0,
  bytes: null,
  startedAt: 1_000,
  finishedAt: 1_100,
  ...over
})

const testo = (title: string | MessageDescriptor): string => (typeof title === 'string' ? title : i18n.t(title))
const caricaCataloghi = () => {
  i18n.load('it', itCatalogEntries())
  i18n.load('en', enCatalogEntries())
}

describe('fase comandi leggibili: il titolo della riga (C3)', () => {
  it('un comando con la descrizione mostra la descrizione, come testo semplice', () => {
    expect(activityTitle(item({ text: 'curl -sL https://www.subito.it/moto', description: "Scarica l'annuncio della moto" }))).toBe("Scarica l'annuncio della moto")
  })

  it('un comando senza descrizione mostra commandLabel (i cinque comandi della cattura di Fabio)', () => {
    const casi: Array<[string, string]> = [
      ['ls ~/subagents 2>/dev/null; ls /box/workspace/ricettario', 'ls · subagents'],
      ['curl -sv -m 30 -o /tmp/img1.webp "https://cdn-images.subito.it/…"', 'curl · cdn-images.subito.it'],
      ['ls -R /workspace/v7special_gtmoto 2>/dev/null; ls …', 'ls · v7special_gtmoto'],
      ['grep -oE \'"[^"]*moto-guzzi[^"]*"\' /tmp/v7.html', 'grep · v7.html'],
      ['cd /workspace && npm test', 'npm']
    ]
    for (const [command, label] of casi) expect(activityTitle(item({ text: command }))).toBe(label)
  })

  it('senza descrizione e senza etichetta resta il comando così com\'è; senza testo «(comando)»', () => {
    expect(activityTitle(item({ text: '  FOO=1 BAR=2  ' }))).toBe('FOO=1 BAR=2')
    caricaCataloghi()
    i18n.activate('it')
    expect(testo(activityTitle(item({ text: '   ' })))).toBe('(comando)')
  })

  it('le azioni sui file: il verbo e il SOLO nome del file, senza la dimensione (in italiano e in inglese)', () => {
    caricaCataloghi()
    const file = (kind: ActivityItem['kind'], target: string) => item({ source: 'action', kind, text: target, status: 'ok', bytes: 2450 })
    i18n.activate('it')
    expect(testo(activityTitle(file('write_file', '/workspace/v7special_gtmoto/INDICE.md')))).toBe('Ha scritto INDICE.md')
    expect(testo(activityTitle(file('copy_in', '/box/workspace/foto.jpg')))).toBe('Copiato dal Mac foto.jpg')
    expect(testo(activityTitle(file('copy_out', '/box/out/rapporto.pdf')))).toBe('Copiato sul Mac rapporto.pdf')
    expect(testo(activityTitle(file('upload', 'dati.csv')))).toBe('Hai caricato dati.csv')
    expect(testo(activityTitle(file('download', '/tmp/immagine.webp')))).toBe('Hai scaricato immagine.webp')
    // senza un nome resta la frase di prima
    expect(testo(activityTitle(file('write_file', '/')))).toBe('Ha scritto file')
    i18n.activate('en')
    expect(testo(activityTitle(file('write_file', '/workspace/v7special_gtmoto/INDICE.md')))).toBe('Wrote INDICE.md')
    expect(testo(activityTitle(file('copy_in', 'foto.jpg')))).toBe('Copied from the Mac foto.jpg')
  })

  it('fileNameOf: l\'ultimo tratto del percorso, con le barre dei due sistemi', () => {
    expect(fileNameOf('/workspace/v7special_gtmoto/INDICE.md')).toBe('INDICE.md')
    expect(fileNameOf('C:\\box\\foto.jpg')).toBe('foto.jpg')
    expect(fileNameOf('foto.jpg')).toBe('foto.jpg')
    expect(fileNameOf('/box/cartella/')).toBe('cartella')
    expect(fileNameOf('')).toBe('')
  })
})

describe('fase comandi leggibili: lo stato e chi l\'ha fatto (C3, C7)', () => {
  it('in corso · riuscito · fallito (exit ≠ 0, anche senza codice) · ucciso, perso, scaduto · errore dei file', () => {
    expect(activityRowState(item({ status: 'running', exitCode: null }))).toBe('running')
    expect(activityRowState(item({ status: 'done', exitCode: 0 }))).toBe('ok')
    expect(activityRowState(item({ status: 'done', exitCode: 2 }))).toBe('error')
    expect(activityRowState(item({ status: 'done', exitCode: null }))).toBe('error')
    expect(activityRowState(item({ status: 'killed' }))).toBe('killed')
    expect(activityRowState(item({ status: 'lost' }))).toBe('lost')
    expect(activityRowState(item({ status: 'expired' }))).toBe('expired')
    expect(activityRowState(item({ source: 'action', kind: 'write_file', status: 'error' }))).toBe('error')
    expect(activityRowState(item({ source: 'action', kind: 'write_file', status: 'ok' }))).toBe('ok')
  })

  it('il filtro «Errori»: solo le voci fallite', () => {
    const voci = [
      item({ id: 'ok', exitCode: 0 }),
      item({ id: 'ko', exitCode: 1 }),
      item({ id: 'run', status: 'running', exitCode: null }),
      item({ id: 'file-ko', source: 'action', kind: 'copy_in', status: 'error' }),
      item({ id: 'ucciso', status: 'killed', exitCode: null })
    ]
    expect(voci.filter(isActivityError).map((x) => x.id)).toEqual(['ko', 'file-ko'])
  })

  it('la parola dello stato: «errore» in rosso, le altre in grigio, niente per in corso e riuscito', () => {
    caricaCataloghi()
    i18n.activate('it')
    expect(testo(activityStateLabel('error')!)).toBe('errore')
    expect(activityStateTone('error')).toBe('destructive')
    expect(testo(activityStateLabel('killed')!)).toBe('ucciso')
    expect(testo(activityStateLabel('lost')!)).toBe('perso')
    expect(testo(activityStateLabel('expired')!)).toBe('scaduto')
    expect(activityStateTone('killed')).toBe('muted')
    expect(activityStateLabel('running')).toBeNull()
    expect(activityStateLabel('ok')).toBeNull()
    expect(activityStateTone('ok')).toBeNull()
    // la parola col suo tono — quella che entrambi i posti scrivono a destra
    expect(activityStateWord('running')).toBeNull()
    expect(activityStateWord('ok')).toBeNull()
    expect(activityStateWord('error')).toEqual({ label: expect.objectContaining({ message: 'errore' }), tone: 'destructive' })
    expect(activityStateWord('lost')).toEqual({ label: expect.objectContaining({ message: 'perso' }), tone: 'muted' })
  })

  it('chi l\'ha fatto: il nome solo se la voce è di un altro bot o di un aiutante', () => {
    expect(activityBy(item({ agentId: 'bot', agentName: 'Bot' }), 'bot')).toBeNull()
    expect(activityBy(item({ agentId: 'sub_1', agentName: 'Ricercatore moto' }), 'bot')).toBe('Ricercatore moto')
    expect(activityBy(item({ agentId: 'sub_2', agentName: '' }), 'bot')).toBeNull()
  })

  it('il modello della riga mette insieme titolo, chi e stato', () => {
    const m = activityRowModel(item({ text: 'ls -la', description: 'Guarda i file del progetto', agentId: 'sub_1', agentName: 'Ricercatore moto', status: 'done', exitCode: 3 }), 'bot')
    expect(m).toEqual({ title: 'Guarda i file del progetto', by: 'Ricercatore moto', state: 'error' })
    expect(activityTitleText(m.title, (x) => i18n.t(x))).toBe('Guarda i file del progetto')
  })
})

describe('fase comandi leggibili: i giorni (C4)', () => {
  const GIORNO = 86_400_000
  // un mercoledì fisso: le date non cambiano con il giorno in cui gira il test
  const now = new Date(2026, 10, 18, 15, 30).getTime() // mercoledì 18 novembre 2026
  const alleOre = (giorniFa: number, ore: number, min: number) => new Date(2026, 10, 18 - giorniFa, ore, min).getTime()

  it('dayKeyOf: mezzanotte locale del giorno', () => {
    expect(dayKeyOf(now)).toBe(new Date(2026, 10, 18).getTime())
  })

  it('«Oggi», «Ieri», poi la data nel formato della Libreria; l\'ordine dal più recente', () => {
    caricaCataloghi()
    i18n.activate('it')
    const voci = [
      item({ id: 'oggi-1', startedAt: alleOre(0, 9, 0) }),
      item({ id: 'ieri-1', startedAt: alleOre(1, 22, 0) }),
      item({ id: 'ieri-2', startedAt: alleOre(1, 8, 0) }),
      item({ id: 'tre-1', startedAt: alleOre(3, 7, 0) }),
      item({ id: 'oggi-2', startedAt: alleOre(0, 15, 0) }),
      item({ id: 'tre-2', startedAt: alleOre(3, 23, 0) })
    ]
    const gruppi = activityDayGroups(voci, now)
    expect(gruppi.map((g) => testo(g.label))).toEqual(['Oggi', 'Ieri', '15 novembre'])
    expect(gruppi.map((g) => g.items.map((x) => x.id))).toEqual([['oggi-2', 'oggi-1'], ['ieri-1', 'ieri-2'], ['tre-2', 'tre-1']])
    expect(gruppi.map((g) => g.key)).toEqual([String(dayKeyOf(now)), String(dayKeyOf(now) - GIORNO), String(new Date(2026, 10, 15).getTime())])
    i18n.activate('en')
    expect(testo(activityDayGroups(voci, now)[0]!.label)).toBe('Today')
    expect(testo(activityDayGroups(voci, now)[1]!.label)).toBe('Yesterday')
  })

  it('un giorno solo, la mezzanotte esatta e la lista vuota', () => {
    caricaCataloghi()
    i18n.activate('it')
    const gruppi = activityDayGroups([item({ id: 'a', startedAt: new Date(2026, 10, 18).getTime() })], now)
    expect(gruppi).toHaveLength(1)
    expect(gruppi[0]!.items.map((x) => x.id)).toEqual(['a'])
    expect(activityDayGroups([], now)).toEqual([])
  })
})
