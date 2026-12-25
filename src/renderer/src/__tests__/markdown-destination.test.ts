import { fakeApiCalls } from './render-helper-install'
import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { findAll, parseHtml, renderHtml, textOf } from './render-helper'
import { markdownDestination } from '../lib/markdown-destination'

const { BotMarkdown } = await import('../components/DocumentMarkdown')

describe('Markdown link destination', () => {
  it.each([
    ['HTTPS://EXAMPLE.INVALID:443', 'https://example.invalid', 'https://example.invalid/'],
    ['http://example.invalid:80/a/../b', 'http://example.invalid', 'http://example.invalid/b'],
    ['http://example.invalid:8080/a%20b?x=1&x=2#section', 'http://example.invalid:8080',
      'http://example.invalid:8080/a%20b?x=1&x=2#section'],
    ['https://bücher.example:8443/caffè?q=PRIVATE#page', 'https://xn--bcher-kva.example:8443',
      'https://xn--bcher-kva.example:8443/caff%C3%A8?q=PRIVATE#page'],
    ['https://[2001:db8::1]:9443/secret?a=1#b', 'https://[2001:db8::1]:9443',
      'https://[2001:db8::1]:9443/secret?a=1#b']
  ])('keeps only the origin for display and the complete canonical URL for opening %s', (input, origin, href) => {
    expect(markdownDestination(input)).toEqual({ origin, href })
  })

  it.each([
    undefined, '', '   ', '#section', 'lib_document', '/workspace/file', '../page',
    '//example.invalid/a', 'https:example.invalid', 'http:/example.invalid', 'https://',
    'ftp://example.invalid/', 'mailto:reader@example.invalid', 'file:///tmp/report',
    'homun://app/lib_document', 'javascript:void(0)', 'data:text/plain,example',
    'https://example.invalid:65536/', 'https://bad host.invalid/', 'http://[bad-address/',
    'https://reader@example.invalid/', 'https://reader:password@example.invalid/',
    'https://:password@example.invalid/', 'https://%61@example.invalid/',
    'https://example.invalid\\other', 'https://example.invalid/path?q=one\\two'
  ])('does not present an invalid or non-web destination for %j', input => {
    expect(markdownDestination(input)).toBeNull()
  })

  it('rejects raw ASCII controls before URL parsing can remove or escape them', () => {
    for (const code of [...Array.from({ length: 32 }, (_, i) => i), 127]) {
      const control = String.fromCharCode(code)
      for (const input of [control + 'https://example.invalid/', 'https://ex' + control + 'ample.invalid/',
        'https://example.invalid/a' + control + 'b', 'https://example.invalid/' + control]) {
        expect(markdownDestination(input), JSON.stringify(input)).toBeNull()
      }
    }
  })

  it('leaves the label readable without making a credential-bearing URL clickable', () => {
    const text = '[Apri il rapporto](https://reader:password@example.invalid/report)'
    const html = renderHtml(createElement(BotMarkdown, { text }))
    expect(html).toContain('Apri il rapporto')
    expect(html).not.toContain('reader:password')
    expect(findAll(parseHtml(html), n => n.tag === 'a')).toHaveLength(0)
  })

  it('replaces an author-supplied chat tooltip with the destination origin without fetching a preview', () => {
    const fetch = vi.fn(() => { throw new Error('Unexpected Markdown preview request') })
    const before = fakeApiCalls.length
    vi.stubGlobal('fetch', fetch)
    try {
      const href = 'https://docs.example.invalid:8443/private-path?key=PRIVATE#section'
      const text = '[Apri il rapporto](' + href + ' "https://different.example.invalid")'
      const html = renderHtml(createElement(BotMarkdown, { text }))
      const links = findAll(parseHtml(html), n => n.tag === 'a')
      expect(links).toHaveLength(1)
      expect(textOf(links[0]!)).toBe('Apri il rapporto')
      expect(links[0]!.attrs.title).toBe('https://docs.example.invalid:8443')
      expect(links[0]!.attrs['aria-description']).toBe('https://docs.example.invalid:8443')
      expect(links[0]!.attrs['aria-haspopup']).toBe('dialog')
      expect(html).not.toContain('data-testid="link-preview"')
      expect(links[0]!.attrs.href).toBe(href)
      expect(html).not.toContain('different.example.invalid')
      expect(html).not.toMatch(/<(?:img|iframe|link|object)\b/i)
      expect(fetch).not.toHaveBeenCalled()
      expect(fakeApiCalls.slice(before)).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
