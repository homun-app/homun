// Fase 16c correzioni (R5.3): la valuta segue la lingua dell'interfaccia —
// Intl.NumberFormat(locale, USD) al posto della virgola fissa: «$0,012» in
// italiano, «$0.012» in inglese. Le CIFRE DECIMALI restano quelle di oggi:
// due per importi ≥ 1, tre sotto (i costi per token sono piccoli). Il
// simbolo resta in TESTA come oggi: i pezzi del numero (separatore, cifre
// decimali, segno) vengono da Intl nella lingua attiva.
export function fmtUsd(n: number, locale: string): string {
  const digits = Math.abs(n) >= 1 ? 2 : 3
  const parts = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).formatToParts(n)
  const symbol = parts.find((p) => p.type === 'currency')?.value ?? '$'
  const minus = n < 0 ? '-' : ''
  const number = parts
    .filter((p) => p.type !== 'currency' && p.type !== 'minusSign')
    .map((p) => p.value)
    .join('')
    // in it Intl mette uno spazio fra numero e simbolo: con il simbolo in
    // testa lo spazio di coda si toglie
    .trim()
  return `${minus}${symbol}${number}`
}

/** A list price as people write it: «5 $», «2,50 $», «0,075 $»; «$5» in English. */
export function fmtPrice(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 3
  }).format(n)
}

/** What was spent: «4,82 $», three decimals under ten cents, and never a zero for what cost something. */
export function fmtCost(n: number, locale: string): string {
  const least = 0.001
  const digits = n >= 0.1 || n === 0 ? 2 : 3
  const money = (value: number): string => new Intl.NumberFormat(locale, {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits
  }).format(value)
  return n > 0 && n < least ? `< ${money(least)}` : money(n)
}

/** An amount of text, rounded: «1,2 mln», «84 mila»; «1.2M», «84K» in English. Under ten thousand the number itself. */
export function fmtAmount(n: number, locale: string): string {
  if (n < 10_000) return n.toLocaleString(locale)
  if (locale !== 'it') return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: n < 999_500 ? 0 : 1 }).format(n)
  if (n < 999_500) return `${Math.round(n / 1000)} mila`
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n / 1e6)} mln`
}
