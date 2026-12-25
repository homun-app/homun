import { useState } from 'react'
import { Trans } from '@lingui/react/macro'
import { InlineImage } from './ui/inline-image'
import { Text } from './ui/text'
import { Button } from './ui/button'
import { api } from '../store'

// A button is never nested in a link. The original link keeps its own destination.
export function MarkdownImage({ src, alt, linked }: { src?: string; alt: string; linked: boolean }) {
  if (!src || linked) return <span>{alt || <Trans id="remote.image">Immagine</Trans>}</span>
  if (/^[\w.-][\w./-]*\.(?:png|jpe?g|gif|webp)$/i.test(src)) {
    return <InlineImage src={src} alt={alt} />
  }
  let url: URL
  try { url = new URL(src) } catch { return <span>{alt}</span> }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return <span>{alt}</span>
  return <RemoteImage key={url.href} url={url} alt={alt} />
}

function RemoteImage({ url, alt }: { url: URL; alt: string }) {
  const [state, set] = useState<'idle' | 'loading' | 'failed' | { data: string }>('idle')
  if (typeof state === 'object') return <InlineImage data-testid="remote-loaded" src={state.data} alt={alt || url.host}
    onError={() => set('failed')} />
  const host = url.origin
  return <Text as="span" size="small" className="inline-flex max-w-full flex-col items-start gap-1 align-middle">
    {alt && <span>{alt}</span>}
    <Button type="button" size="sm" variant="secondary" className="h-auto min-h-control-sm max-w-full break-all whitespace-normal text-left"
      data-testid="remote-load" disabled={state === 'loading'} onClick={async e => {
        if (!e.isTrusted || state === 'loading') return
        set('loading')
        try {
          const data = await api.loadChatImage(url.href)
          set(data ? { data } : 'failed')
        } catch { set('failed') }
      }}>
      {state === 'loading' ? <Trans id="remote.loading">Caricamento…</Trans>
        : state === 'failed' ? <Trans id="remote.retry">Riprova da {host}</Trans>
          : <Trans id="remote.load">Carica immagine da {host}</Trans>}
    </Button>
    <Text as="span" size="caption" tone="muted"><Trans id="remote.ip">Il sito vedrà il tuo indirizzo IP.</Trans></Text>
    {state === 'failed' && <Text as="span" size="inherit" role="alert" tone="destructive"><Trans id="remote.failed">Immagine non disponibile.</Trans></Text>}
  </Text>
}
