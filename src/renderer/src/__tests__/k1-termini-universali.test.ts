// K1 (fase team-bot, girata con la nuova grafica): in italiano un gruppo di bot
// si chiama «Squadra/Squadre», come nei mockup approvati da Fabio il 27 dicembre
// 2026. In inglese resta «team». La guardia copre i DUE piani dove il testo
// vive: i cataloghi (msgstr di it ed en) e i sorgenti (le macro visibili
// t`…` / msg`…` / <Trans>…</Trans> del renderer + le stringhe `message:` dei
// messaggi a id esplicito). Le chiavi e il codice restano quelli di oggi (la
// categoria 'squadra', gli id group.nowCoordinates…): cambia solo quello che
// l'utente legge.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parsePo } from './po-helper'

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

// ANCORA DA CAMBIARE: file che un'altra unione sta modificando. L'elenco può
// solo accorciarsi: un file senza più «team» che resta qui fa fallire la prova.
const IN_ATTESA = ['App.tsx', 'components/ApprovalCard.tsx', 'components/RightPanel.tsx', 'components/TeamChat.tsx', '../../shared/ui-messages.ts']

const TEAM = /\bteams?\b/i
/** I testi visibili di un sorgente: macro, <Trans>, forme del plurale, messaggi a id esplicito. Le espressioni ${…} e {…} non sono testo. */
function testi(src: string): string[] {
  const out = [
    ...[...src.matchAll(/\b(?:t|msg)`([^`]*)`/g)].map((m) => m[1]),
    ...[...src.matchAll(/<Trans(?:\s[^>]*)?>([\s\S]*?)<\/Trans>/g)].map((m) => m[1]),
    ...[...src.matchAll(/\b(?:zero|one|two|few|many|other)="([^"]*)"/g)].map((m) => m[1]),
    ...[...src.matchAll(/\bmessage:\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)/g)].map((m) => m[1] ?? m[2] ?? m[3])
  ]
  return out.map((s) => s.replace(/\$?\{[^{}]*\}/g, '…'))
}
const sorgenti = [
  ...readdirSync(fileURLToPath(new URL('..', import.meta.url)), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__')),
  '../../shared/ui-messages.ts'
]
const conTeam = (f: string): string[] => testi(read(`../${f}`)).filter((s) => TEAM.test(s))

describe('K1: «Squadra/Squadre» al posto di «Team» nei testi italiani', () => {
  it('il catalogo IT dice «team» solo nei testi dei file in attesa', () => {
    const attesi = new Set(IN_ATTESA.flatMap(conTeam))
    const bad = [...parsePo('it')]
      .filter(([, str]) => TEAM.test(str.replace(/\{\w+\}/g, '…')) && !attesi.has(str.replace(/\{\w+\}/g, '…')))
      .map(([id, str]) => `${id} → ${str}`)
    expect(bad).toEqual([])
  })

  it('il catalogo EN dice sempre team, mai «squadra»', () => {
    const bad = [...parsePo('en')].filter(([, str]) => /squadr/i.test(str)).map(([id, str]) => `${id} → ${str}`)
    expect(bad).toEqual([])
  })

  it('nessun testo visibile dei sorgenti dice «team», tranne nei file in attesa', () => {
    expect(sorgenti.length).toBeGreaterThan(100)
    const bad = sorgenti.filter((f) => !IN_ATTESA.includes(f)).flatMap((f) => conTeam(f).map((s) => `${f}: ${s}`))
    expect(bad).toEqual([])
  })

  it('i file in attesa hanno ancora qualcosa da cambiare: altrimenti escono dall\'elenco', () => {
    expect(IN_ATTESA.filter((f) => conTeam(f).length === 0)).toEqual([])
  })

  it('l\'etichetta di gruppo del centro è tradotta e dice «squadra · N» (non un literal)', () => {
    const src = read('../components/ApprovalsCenter.tsx')
    // il gruppo squadra e il gruppo bot passano ENTRAMBI dalla macro msg`…`
    // (un template literal nudo non si traduce: in inglese restava «squadra · 2»)
    expect(src).toMatch(/g\.kind === 'squad' \? i18n\.t\(msg`squadra · /)
    expect(src).toMatch(/: i18n\.t\(msg`bot · /)
    expect(src).not.toMatch(/\? `squadra · /)
    expect(src).not.toMatch(/: `bot · /)
  })
})
