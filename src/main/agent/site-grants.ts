// Legacy keys remain readable for inspection and revocation only.
import { registrableDomainOf } from './seen-urls'

/**
 * Il tool VIRTUALE del grant di sito: una sola voce in «Impostazioni ›
 * Approvazioni» per dominio, revocabile da lì. Il target è site:<dominio
 * registrabile> (come il confine dei grant di missione di S1).
 */
export const SITE_GRANT_TOOL = 'browser-site'

/** La chiave del grant: site:<dominio registrabile>. */
export function siteGrantKey(domain: string): string {
  return `site:${domain}`
}

/**
 * Il dominio registrabile dell'URL della pagina della card (riusa
 * registrableDomainOf di T5): www.lefrecce.it → lefrecce.it,
 * biglietti.trenitalia.com → trenitalia.com. Un IP o un host senza punti
 * (127.0.0.1, localhost) è il confine stesso. NULL quando l'URL non ha un
 * confine di sito: about:blank, data:, file:, url rotta — niente grant
 * (la decisione vale «una volta»), come missionGrantTarget di S1.
 */
export function siteGrantDomainOfUrl(url: string): string | null {
  let host: string
  try {
    const u = new URL(String(url ?? ''))
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null
    host = u.hostname.toLowerCase()
  } catch {
    return null
  }
  // un IP o un host senza punti non ha un dominio registrabile: l'host è il confine
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || !host.includes('.')) return host
  const dom = registrableDomainOf(host)
  return dom || null
}
