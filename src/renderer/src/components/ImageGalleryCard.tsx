import { useState } from 'react'
import { Trans } from '@lingui/react/macro'
// lo stesso portale dei pezzi di components/ui (dialog, menu): lo spazio dei nomi di radix-ui
import { Portal as PortalPrimitive } from 'radix-ui'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload } from '../../../shared/types'
import { galleryCardRows } from '../../../shared/chat-images'
import { ChatCard } from './ui/chat-card'
import { Button } from './ui/button'
import { Text } from './ui/text'

export function ImageGalleryCard({ entry }: { entry: TranscriptEntry }) {
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const message = meta.message as Extract<SendMessagePayload, { type: 'images' }> | undefined
  const [zoom, setZoom] = useState<number | null>(null)
  if (!message) return null
  const rows = galleryCardRows(message.images)
  if (!rows.length) return null
  const zoomed = zoom !== null ? rows[zoom] : null
  return (
    <ChatCard testId="image-gallery" titolo={message.caption || undefined}>
      <div className="flex flex-wrap gap-3">
        {rows.map((r, i) => (
          <figure key={r.src} className="w-36">
            <Button
              variant="ghost"
              className="h-auto w-full overflow-hidden p-0"
              onClick={() => setZoom(i)}
              title={r.domain}
            >
              {/* il src è SEMPRE homun:// (galleryCardRows scarta tutto il resto) */}
              <img src={r.src} alt={r.alt} loading="lazy" className="h-24 w-full object-cover" />
            </Button>
            <Text as="figcaption" size="small" tone="muted" shrink={false} className="mt-1 flex items-center justify-between gap-1">
              <Text as="span" size="inherit" truncate>{r.domain}</Text>
              {r.pageUrl && (
                <Button variant="link" asChild>
                  <a href={r.pageUrl} target="_blank" rel="noreferrer"><Trans>pagina</Trans></a>
                </Button>
              )}
            </Text>
          </figure>
        ))}
      </div>
      {zoomed && (
        // The portal lets the preview cover the window beyond the chat container.
        <PortalPrimitive.Portal>
          <div
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/70 p-6"
            role="dialog"
            aria-modal="true"
            onClick={() => setZoom(null)}
          >
            <img src={zoomed.src} alt={zoomed.alt} className="min-h-0 max-h-full max-w-full object-contain rounded-surface" onClick={(e) => e.stopPropagation()} />
            <Text size="small" className="text-white/80" onClick={(e) => e.stopPropagation()}>
              {zoomed.domain}
              {zoomed.pageUrl && (
                <>
                  {' · '}
                  <Button variant="link" asChild>
                    <a href={zoomed.pageUrl} target="_blank" rel="noreferrer"><Trans>pagina</Trans></a>
                  </Button>
                </>
              )}
            </Text>
          </div>
        </PortalPrimitive.Portal>
      )}
    </ChatCard>
  )
}
