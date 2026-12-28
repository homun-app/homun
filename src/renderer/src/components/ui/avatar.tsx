// C1 (fase linguaggio): Avatar — la mascotte del bot, pezzo d'identità del
// catalogo. Avvolge il disegno VERO (bot/Bot.tsx: le cinque famiglie, la
// palette della mascotte) e ne chiude le misure: la demo della galleria
// disegnava un cerchio qualsiasi e le cinque famiglie si vedevano tutte
// uguali — il disegno vero si chiede a questo pezzo, non lo si rifà.
// Approved mockups (27 December 2026): the row face is 24 (the house of the
// ListRow sign), so `md` is 24; `title` is the text the pointer reads.
import { Bot, type BotProps } from '../../bot/Bot'
import type { BotColor, BotFamily } from '../../../../shared/types'

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl'

const SIZE: Record<AvatarSize, number> = {
  sm: 20, // accanto a un nome nel testo
  md: 24, // la riga di elenco (la casa del segno di ListRow) e la colonna a destra
  lg: 40, // la testata di scheda (come i loghi da 40)
  xl: 64 // la presentazione (la card, il pannello)
}

/** La mascotte del bot: famiglia e colore suoi, la misura del catalogo. */
export function Avatar({ family, color, size = 'md', state, label, title, track, dimmed }: {
  family: BotFamily
  color: BotColor
  /** sm 20 · md 24 (default, rows and the right column) · lg 40 (headers) · xl 64 */
  size?: AvatarSize
  /** lo stato del bot (idle di default): cambia gli occhi e le antenne */
  state?: BotProps['state']
  /** il nome accessibile («Competitoor»): senza, il disegno è aria-hidden */
  label?: string
  /** what the pointer reads over the face (the bot's name, when the row does not say it) */
  title?: string
  /** false in lists and cards: the face does not follow the pointer */
  track?: boolean
  /** bot offline: spento */
  dimmed?: boolean
}): React.ReactNode {
  const bot = <Bot family={family} color={color} state={state ?? 'idle'} size={SIZE[size]} label={label} track={track} dimmed={dimmed} />
  // the drawing has no attribute of its own: the text of the pointer sits on a wrapper
  return title === undefined ? bot : <span title={title} className="block">{bot}</span>
}
