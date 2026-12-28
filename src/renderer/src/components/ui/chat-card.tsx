import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils'
import { LOGO_CLASS } from '../../lib/app-logos'
import { AppLogo } from './app-logo'
import { Icon } from './icon'
import { Notice } from './notice'
import { Text } from './text'

export type ChatCardTone = 'match' | 'muted' | 'waiting' | 'error'

const CARD = 'rounded-surface border px-card-inset py-4 border-input bg-card'
const TONE: Record<ChatCardTone, string> = {
  match: 'rounded-surface bg-muted',
  muted: CARD,
  waiting: CARD,
  error: 'rounded-menu bg-muted px-4 py-btn-inset'
}

/**
 * K3 (fase conversione-chat): la SUPERFICIE da sola — la stessa di ChatCard
 * (raggio di superficie, respiro 16 e 18 ai lati, larga quanto la colonna, il testo che va a
 * capo DENTRO, il fondo del tono) SENZA testata, ritmo né azioni. La usano
 * solo i gusci di prima ancora non convertiti (K4, K5: CardBlock e i suoi
 * fratelli in DecidedRow.tsx), così una fonte sola decide la superficie di
 * ogni card finché l'ultima non passa a ChatCard.
 */
export function ChatSurface({ tone = 'muted', className, testId, children }: {
  /** il fondo: tenue (il default) · attesa · errore */
  tone?: ChatCardTone
  className?: string
  testId?: string
  children: ReactNode
}): ReactNode {
  return (
    <div
      className={cn('min-w-0', tone !== 'match' && 'w-full wrap-anywhere', TONE[tone], className)}
      data-testid={testId}
    >
      {children}
    </div>
  )
}

export function ChatCard({ tone = 'muted', avviso, logo, nome, icona, titolo, titoloGrande = false, sottotitolo, nota, azioni, inLinea = false, className, testId, children }: {
  tone?: ChatCardTone
  /** l'avviso in cima alla card (per esempio la proposta nata dopo letture esterne) */
  avviso?: ReactNode
  /** il file del logo (un URL): nella testata, ai 32 delle righe */
  logo?: string | null
  /** senza file del logo, l'iniziale di questo nome sulla piastrella */
  nome?: string
  /** senza logo né iniziale, il segno del collegamento: un'icona lucide nella piastrella da 32 */
  icona?: LucideIcon
  /** il titolo: il testo del corpo in peso medio; va a capo dentro la card */
  titolo?: ReactNode
  /**
   * K3: il titolo GRANDE — la frase che si legge prima di decidere (le card di
   * approvazione: text-title, peso 600). Senza, il titolo è la riga di peso
   * medio di una proposta (il nome della cosa)
   */
  titoloGrande?: boolean
  /** la riga grigia sotto il titolo (si tronca) */
  sottotitolo?: ReactNode
  /** ciò che completa il titolo, contro il bordo destro: un'etichetta (Tag), una didascalia */
  nota?: ReactNode
  /** la riga delle azioni: in fondo, i bottoni in fila */
  azioni?: ReactNode
  inLinea?: boolean
  className?: string
  testId?: string
  /** il corpo della card */
  children?: ReactNode
}): ReactNode {
  const haTestata = titolo !== undefined || Boolean(logo) || nome !== undefined || icona !== undefined
  const header = haTestata && (
    <div className={cn('flex min-w-0 items-center', inLinea ? 'grow basis-44 gap-btn-inset' : 'flex-wrap gap-2')}>
      {logo ? (
        <img src={logo} alt="" className={cn(LOGO_CLASS, 'size-8')} />
      ) : nome !== undefined ? (
        <AppLogo logo={null} name={nome} className="size-8 text-reading" />
      ) : icona !== undefined ? (
        <span className={cn('grid shrink-0 place-items-center text-muted-foreground', inLinea ? 'size-icon' : 'size-8')}><Icon icon={icona} /></span>
      ) : null}
      {titolo !== undefined && (
        <div className="min-w-0 flex-1">
          <Text size="chat" weight={tone === 'error' ? 'normal' : inLinea ? 'medium' : 'semibold'} className={cn(titoloGrande && 'wrap-anywhere')}>{titolo}</Text>
          {sottotitolo !== undefined && <Text size="small" tone="muted">{sottotitolo}</Text>}
        </div>
      )}
      {nota !== undefined && <span className="shrink-0 max-w-full">{nota}</span>}
    </div>
  )
  if (tone === 'error') {
    return (
      <Notice
        fill
        tone="destructive"
        testId={testId}
        className={className}
        action={azioni}
        description={haTestata ? children : undefined}
      >
        {avviso}
        {haTestata ? header : children}
      </Notice>
    )
  }
  return (
    <ChatSurface
      tone={tone}
      className={cn('flex', inLinea ? 'flex-wrap items-center gap-btn-inset' : 'flex-col gap-nav-inset', className)}
      testId={testId}
    >
      {avviso}
      {header}
      {children}
      {azioni !== undefined && (
        <div className={cn('flex flex-wrap items-center', inLinea ? 'ml-auto max-w-full gap-btn-inset' : 'gap-2')}>{azioni}</div>
      )}
    </ChatSurface>
  )
}

/**
 * K3 (fase conversione-chat): il blocco DENTRO una card (l'incavo): il
 * comando da approvare, gli argomenti di un'azione, i dettagli di una
 * routine — su fondo tenue, col raggio dei menu (12: dentro una superficie
 * da 14) e il respiro di 12. Le righe dentro si scrivono con Text; il ritmo
 * lo decide chi lo riempie (flex-col e le distanze dei token).
 * K4a: `tone` decide il fondo — `card`, l'incavo (il default) · `waiting`, la
 * FASCIA D'ATTESA dentro una card tenue: la richiesta di chi aspetta te
 * (l'aiutante fermo su un'approvazione), lo stesso ambra del tono della card.
 */
export function CardBlock({ tone = 'card', className, testId, children }: {
  /** il fondo: card, il riquadro tenue (il default) · waiting, lo stesso con le parole del colore dell'attesa */
  tone?: 'card' | 'waiting'
  className?: string
  testId?: string
  children: ReactNode
}): ReactNode {
  return (
    <div className={cn('rounded-menu bg-muted px-4 py-btn-inset text-body', tone === 'waiting' && 'text-waiting', className)} data-testid={testId}>
      {children}
    </div>
  )
}

/** What a bot says: plain words on the page, as wide as the chat. */
export function ReplySurface({ children }: { children: ReactNode }) {
  return <div className="w-full min-w-0 text-chat wrap-anywhere" data-testid="chat-reply" data-chat-text="">{children}</div>
}
