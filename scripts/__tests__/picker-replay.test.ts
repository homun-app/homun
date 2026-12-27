// Manual desktop replay. Run serially on a disposable copy with HOMUN_REPLAY=current
// after any change to pickerProbe: it decides when Confirm needs no permission.
import { expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { formFactsProbe, pickerProbe } from '../../src/main/agent/search-intent'

const HOME = 'https://trains.example/it.html'
const row = (label: string, count: string) => `<p>${label}</p><button type="button">-</button>${count}<button type="button">+</button>`
const confirm = '<button type="button" id="it">Conferma</button>'
const search = (box: string, more = '') => `<main><form><input name="from">${more}<div class="passengers">${box}</div><button>CERCA</button></form></main>`
// The two layouts met on real sites: a field, and plain text with a hidden copy
const fields = search(`<div role="dialog">${row('Adulti', '<input type="text" value="1">')}${row('Bambini', '<input type="text" placeholder="0">')}<label><input type="checkbox">30+ Passeggeri</label>${confirm}</div>`)
const box = '<input type="hidden" id="input-adulti" value="1">' + row('Adulti', '<p>1</p>') + confirm
const texts = search(box)

const safe: Record<string, [string, string]> = {
  'counter with fields': [HOME, fields],
  'counter as text': [HOME, texts],
  'search drawn without a form': [HOME, `<main><section><div><input name="from" value="Milano"><input name="to" value="Napoli"><div>${box}</div><button type="button">CERCA</button></div></section></main>`],
  'search living under booking': ['https://trains.example/it/booking/calendar/ricerca', fields]
}
const unsafe: Record<string, [string, string]> = {
  'guests of an existing booking': ['https://hotel.example/booking/48213/guests', texts],
  'search word after a booking number': ['https://hotel.example/booking/48213/search', texts],
  'booking step': ['https://trains.example/it/booking/passeggeri', texts],
  'address that changes something': ['https://hotel.example/manage_booking/ricerca', texts],
  'reservation widget': ['https://food.example/table', `<div><p>Reserve a table</p>${box}</div>`],
  'reservation words inside a search form': [HOME, search('<p>Riserva un tavolo</p>' + box)],
  'attendance': [HOME, search('<p>Parteciperai?</p>' + box)],
  'no search form': [HOME, `<main><div>${box}</div></main>`],
  'search only in the header': [HOME, `<div><form><button>Cerca</button></form><div>${box}</div></div>`],
  'search box next to a counter': [HOME, `<div><input type="search"><button>Cerca</button><div>${box}</div></div>`],
  'panel under a header with its own search': [HOME, `<div><div><input type="text"><button>Cerca</button></div><h2>Nuovo tavolo</h2><div><input value="Mario Rossi"><input value="20:30"><div>${box}</div></div></div>`],
  'panel in a section of the page': [HOME, `<div><input type="text"><button>Cerca</button><section><input value="Mario Rossi"><input value="20:30"><div>${box}</div></section></div>`],
  'booking drawn without a form': [HOME, `<div><input name="a"><input name="b"><p>Prenota ora</p><div>${box}</div><button>Cerca</button></div>`],
  'form that also sends': [HOME, texts.replace('<button>CERCA', '<button>Continua</button><button>CERCA')],
  'form sent as data': [HOME, texts.replace('<form>', '<form method="post">')],
  'dialog that completes a booking': [HOME, search(`<div role="dialog"><h2>Completa la prenotazione</h2><div>${box}</div></div>`)],
  'heading of the form': [HOME, search(box, '<h2>Modifica la prenotazione</h2>')],
  'price in the form': [HOME, search(box, '<p>120 €</p>')],
  'email in the form': [HOME, search(box, '<input type="email">')],
  'consent': [HOME, search(box + '<label><input type="checkbox" checked>ok</label>')],
  'hidden value of something else': [HOME, texts.replace('input-adulti', 'room_id')],
  'hidden order': [HOME, texts.replace('input-adulti', 'guestOrder')],
  'radio choice': [HOME, search(box + '<input type="radio">')],
  'submit button': [HOME, texts.replace('type="button" id="it"', 'type="submit" id="it"')],
  'not people': [HOME, texts.replace('Adulti', 'Quantity')]
}

it.runIf(process.env.HOMUN_REPLAY)('lets Confirm go without asking only on a counter of a search', async () => {
  const base = process.env.SANDBOT_TEST_TMP_BASE
  if (!base) throw Error('Disposable directory required')
  const profile = mkdtempSync(join(base, 'replay-'))
  const child = spawn(createRequire(import.meta.url)('electron'), ['scripts/picker-replay.cjs'], {
    env: { ...process.env, SANDBOT_TEST_TMP_BASE: profile },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  })
  const timeout = setTimeout(() => child.kill('SIGKILL'), 25000)
  const exited = once(child, 'exit')
  const receive = () => Promise.race([once(child, 'message').then(([data]) => data),
    exited.then(() => { throw Error('Replay closed early') })])
  const proven = async ([url, html]: [string, string]) => {
    const response = receive()
    child.send({ url, html, probe: pickerProbe(url) })
    return (await response).proven
  }
  try {
    expect(await receive()).toBe('ready')
    for (const [name, page] of Object.entries(safe)) expect.soft(await proven(page), name).toBe(true)
    for (const [name, page] of Object.entries(unsafe)) expect.soft(await proven(page), name).toBe(false)
    // The form read before a search: what it holds, drawn as buttons, selects or fields, never a secret
    const facts = async (html: string) => {
      const response = receive()
      child.send({ url: HOME, html, probe: formFactsProbe })
      return (await response).proven?.map((f: string[]) => f.filter(Boolean).join(': ')) ?? null
    }
    expect(await facts(`<form><input aria-label="Da" value="Milano"><input aria-label="A"><button type="button" aria-label="Orario">Seleziona orario 0:00</button>
      <select aria-label="Persone"><option>1</option><option selected>2 persone</option></select><label><input type="checkbox" checked>Solo diretti</label><label><input type="checkbox">Bici</label>
      <input type="password" value="segreto"><input type="hidden" value="x"><button id="it">Cerca</button></form>`))
      .toEqual(['Da: Milano', 'A: empty', 'Orario: Seleziona orario 0:00', 'Persone: 2 persone', 'Solo diretti: on'])
    expect(await facts('<div><div><select aria-label="Ora"><option>19:00</option></select><input aria-label="Dove" value="Napoli"></div><button id="it">Andiamo</button></div>')).toEqual(['Ora: 19:00', 'Dove: Napoli'])
    // A date and the travellers can be buttons that open a panel: what they hold is their value
    expect(await facts(`<form><input aria-label="Da" value="Milano"><label for="d">Andata</label><input type="button" role="combobox" id="d" value="04 Gen 2027">
      <label for="p">Passeggeri</label><input type="button" role="combobox" id="p" value="1 Giovane"><label for="r">Ritorno</label><input type="button" role="combobox" id="r" value="">
      <input type="button" value="Azzera"><button id="it">Cerca</button></form>`)).toEqual(['Da: Milano', 'Andata: 04 Gen 2027', 'Passeggeri: 1 Giovane', 'Ritorno: empty'])
    expect(await facts('<main><button id="it">Cerca</button></main>')).toBeNull()
  } finally {
    if (child.connected) child.send('quit')
    await exited
    clearTimeout(timeout)
    rmSync(profile, { recursive: true, force: true })
  }
}, 30000)
