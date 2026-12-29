import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/*
 * Fase design (DS2): cn — la fusione delle classi — deve CONOSCERE i token con
 * un nome di DS1. twMerge di fabbrica conosce solo la scala di Tailwind: per
 * lui ogni text-<nome> che non è una taglia (xs…9xl) è un COLORE, perciò
 *     twMerge('text-small text-muted-foreground')  →  «text-muted-foreground»
 * la taglia spariva, e una riga dichiarata text-small usciva a 14 px. I raggi
 * (rounded-control non toglieva rounded-full) e le distanze con nome
 * (h-control, gap-row-gap) non erano nemmeno riconosciuti: una className non
 * li sovrascriveva mai. Qui si dice a twMerge quali nomi esistono, per scala:
 * sono quelli di @theme static in styles.css, e lo controlla
 * __tests__/design-cn.test.ts (li legge da lì: un token nuovo che cn non
 * conosce lo rende rosso).
 * «block» (16 px) NON c'è, di proposito: twMerge ha il gruppo inline-* delle
 * misure logiche (inline-size) e con «block» nella scala la classe
 * «inline-block» verrebbe letta come una misura — non si fonderebbe più con
 * flex. Sulle classi di fabbrica l'esito non cambia (stesso test).
 */
const merge = extendTailwindMerge({
  extend: {
    theme: {
      // le otto dimensioni di testo (A1: aggiunto label 11/16)
      text: ['label', 'caption', 'small', 'body', 'chat', 'bubble', 'reading', 'title', 'page', 'heading', 'figure'],
      // i raggi con nome (rounded-full è di fabbrica)
      radius: ['badge', 'control', 'button', 'field', 'segment', 'menu', 'choice', 'surface', 'composer', 'dialog'],
      // le distanze con nome, e le larghezze del contenuto (le legge max-w-)
      spacing: ['page-margin', 'page-margin-narrow', 'hair', 'section', 'section-head', 'group', 'row', 'row-nav', 'row-text', 'row-pad', 'row-gap', 'control', 'control-sm', 'col-head', 'side-pad', 'row-inset', 'row-side', 'side-section', 'side-group', 'field', 'chip', 'icon', 'btn-inset', 'bubble-inset', 'chat-gap', 'chat-edge', 'chat-top', 'btn-gap', 'label-gap', 'nav-inset', 'item-pad', 'choice-pad', 'menu-pad', 'seg-pad', 'card-inset', 'empty', 'reading', 'chat', 'composer', 'settings', 'usage', 'page', 'wide', 'sentence', 'foot']
    }
  }
})

/** Merge delle classi Tailwind (utility cn dei componenti): l'ultima vince — sui token di DS1 come sulla scala di Tailwind. */
export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs))
}
