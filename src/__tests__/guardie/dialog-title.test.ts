// Fase spazi (S5): GUARDIA del titolo dei dialoghi.
// Regola di styles.css / DESIGN.md: il titolo dei dialoghi usa DialogTitle così
// com'è (`text-title` 20/28, carattere dell'interfaccia). Nessun DialogTitle
// (né SheetTitle / AlertDialogTitle) fuori da components/ui/ può avere nel
// className `font-display`, `text-page`, `text-[` o una classe `text-` di
// taglia. `sr-only` e le classi di impaginazione (es. `flex items-center gap-2`)
// sono ammesse.
import { describe, expect, it } from 'vitest'
import { leggiSorgenti } from './sorgenti'

const TAG_TITOLO = /<(DialogTitle|SheetTitle|AlertDialogTitle)\b/g
const CLASSE_VIETATA =
  /(?<![\w-])(?:font-display|text-(?:page|title|subtitle|reading|chat|body|small|caption|label|micro|xs|sm|base|lg|xl|[2-9]xl)|text-\[[^\]\s]+\]?)(?![\w-])/g

/** Estrae gli attributi del tag JSX a partire dall'indice dopo il nome del tag, rispettando le graffe. */
const estraiAttributi = (testo: string, inizio: number): string => {
  let depth = 0
  let quote: string | null = null
  for (let i = inizio; i < testo.length; i++) {
    const ch = testo[i]!
    if (quote) {
      if (ch === '\\') { i++; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue }
    if (ch === '{') { depth++; continue }
    if (ch === '}') { depth = Math.max(0, depth - 1); continue }
    if (ch === '>' && depth === 0) return testo.slice(inizio, i)
  }
  return ''
}

/** Estrae il contenuto dell'attributo className="..." / className='...' / className={...}. */
const estraiClassName = (attrs: string): string => {
  const m = /\bclassName\s*=\s*/.exec(attrs)
  if (!m) return ''
  const pos = m.index + m[0].length
  const first = attrs[pos]
  if (first === '"' || first === "'") {
    const end = attrs.indexOf(first, pos + 1)
    return end > pos ? attrs.slice(pos + 1, end) : ''
  }
  if (first === '{') {
    let depth = 0
    for (let i = pos; i < attrs.length; i++) {
      if (attrs[i] === '{') depth++
      else if (attrs[i] === '}') {
        depth--
        if (depth === 0) return attrs.slice(pos + 1, i)
      }
    }
  }
  return ''
}

export const violazioniTitoloDialogo = (rel: string, testo: string): string[] => {
  const out: string[] = []
  for (const m of testo.matchAll(TAG_TITOLO)) {
    const attrs = estraiAttributi(testo, m.index + m[0].length)
    const cls = estraiClassName(attrs)
    if (!cls) continue
    const vietate = [...cls.matchAll(CLASSE_VIETATA)].map((x) => x[0])
    if (vietate.length > 0) {
      const riga = testo.slice(0, m.index).split('\n').length
      out.push(`${rel}:${riga} <${m[1]}> (${vietate.join(' ')})`)
    }
  }
  return out
}

describe('S5: guardia del titolo dei dialoghi', () => {
  const sorgenti = leggiSorgenti('src/renderer/src', ['.tsx'], {
    escludi: ['src/renderer/src/components/ui', '__tests__']
  })

  it('nessun DialogTitle / SheetTitle / AlertDialogTitle fuori da components/ui/ usa text-page, text-[, font-display o una classe text- di taglia', () => {
    const violazioni: string[] = []
    for (const { rel, testo } of sorgenti) {
      violazioni.push(...violazioniTitoloDialogo(rel, testo))
    }
    expect(violazioni, `${violazioni.length} usi vietati su titoli di dialogo`).toEqual([])
  })

  it('riconosce le classi vietate e lascia passare sr-only e classi di layout', () => {
    expect(violazioniTitoloDialogo('a.tsx', '<DialogTitle className="sr-only">Ok</DialogTitle>')).toEqual([])
    expect(violazioniTitoloDialogo('a.tsx', '<DialogTitle className="flex items-center gap-2">Ok</DialogTitle>')).toEqual([])
    expect(violazioniTitoloDialogo('a.tsx', '<DialogTitle className="font-display text-page">No</DialogTitle>')).toEqual([
      'a.tsx:1 <DialogTitle> (font-display text-page)'
    ])
    expect(violazioniTitoloDialogo('a.tsx', '<SheetTitle className="text-title">No</SheetTitle>')).toEqual([
      'a.tsx:1 <SheetTitle> (text-title)'
    ])
    expect(violazioniTitoloDialogo('a.tsx', '<AlertDialogTitle className="text-[22px] text-lg">No</AlertDialogTitle>')).toEqual([
      'a.tsx:1 <AlertDialogTitle> (text-[22px] text-lg)'
    ])
  })
})
