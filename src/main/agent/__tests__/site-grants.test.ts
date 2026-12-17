import { describe, expect, it } from 'vitest'
import {
  SITE_GRANT_TOOL, siteGrantKey, siteGrantDomainOfUrl
} from '../site-grants'

describe('P3: siteGrantDomainOfUrl — il dominio registrabile dell\'URL della card', () => {
  it('www e sottodomini → il dominio registrabile (lefrecce.it, trenitalia.com)', () => {
    expect(siteGrantDomainOfUrl('https://www.lefrecce.it/Italo/RicercaTreno')).toBe('lefrecce.it')
    expect(siteGrantDomainOfUrl('https://biglietti.trenitalia.com/it/ acquista')).toBe('trenitalia.com')
    expect(siteGrantDomainOfUrl('http://viaggi.trenitalia.com')).toBe('trenitalia.com')
  })

  it('i SLD noti a tre etichette (co.uk → bbc.co.uk)', () => {
    expect(siteGrantDomainOfUrl('https://www.bbc.co.uk/news')).toBe('bbc.co.uk')
  })

  it('un IP o un host senza punti è il confine stesso (il sito finto delle sonde su 127.0.0.1)', () => {
    expect(siteGrantDomainOfUrl('http://127.0.0.1:8123/pagina')).toBe('127.0.0.1')
    expect(siteGrantDomainOfUrl('http://localhost:3000')).toBe('localhost')
  })

  it('about:blank, data:, file:, url rotta o senza host → NULL (nessun confine, niente grant)', () => {
    expect(siteGrantDomainOfUrl('about:blank')).toBeNull()
    expect(siteGrantDomainOfUrl('data:text/html,ciao')).toBeNull()
    expect(siteGrantDomainOfUrl('file:///etc/passwd')).toBeNull()
    expect(siteGrantDomainOfUrl('')).toBeNull()
    expect(siteGrantDomainOfUrl('ht!tp://[')).toBeNull()
  })
})

describe('P3: la chiave del grant e cosa copre', () => {
  it('la chiave è site:<dominio registrabile>; il tool virtuale è uno solo', () => {
    expect(SITE_GRANT_TOOL).toBe('browser-site')
    expect(siteGrantKey('lefrecce.it')).toBe('site:lefrecce.it')
  })
})
