// L'icona e il colore di una squadra, sui mockup approvati il 27 dicembre 2026: il segno che la
// distingue nella barra, nella ricerca e in testa alla chat, e il pannello che li sceglie. Sono della
// squadra, non del bot che la coordina. I valori stanno in shared/team-look, qui c'è il disegno.
import { useRef, useState, type ReactElement, type ReactNode } from 'react'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Trans, useLingui } from '@lingui/react/macro'
import { Popover, ToggleGroup } from 'radix-ui'
import {
  BookOpen, Briefcase, Calendar, Camera, ChartColumn, Clipboard, Clock, Coffee, Factory, FileText, Flag, Folder, Gift, Globe, GraduationCap, Hammer, HandCoins, Heart, House, Image, Key, Landmark, Leaf, Lightbulb, ListChecks, Mail, MapPin, Megaphone, Monitor, Package, Palette, Phone, Presentation, Receipt, Scale, Send, Shield, ShoppingCart, Star, Store, Sun, Target, Truck, Users, Utensils, Wallet, Wrench, Zap,
  type LucideIcon
} from 'lucide-react'
import { TEAM_COLORS, TEAM_ICONS, teamColorOf, teamIconOf, type TeamColor, type TeamIcon } from '../../../../shared/team-look'
import { cn } from '../../lib/utils'
import { Icon } from './icon'
import { SearchField } from './search-field'
import { Text } from './text'

/** null = nessuna scelta: l'icona delle persone, senza colore. */
export interface TeamLook { icon?: TeamIcon | null; color?: TeamColor | null }

const ICONS: Record<TeamIcon, [LucideIcon, MessageDescriptor]> = {
  users: [Users, msg`Persone`],
  'shopping-cart': [ShoppingCart, msg`Acquisti`],
  store: [Store, msg`Negozio`],
  package: [Package, msg`Pacco`],
  truck: [Truck, msg`Consegne`],
  factory: [Factory, msg`Fabbrica`],
  receipt: [Receipt, msg`Scontrino`],
  wallet: [Wallet, msg`Portafoglio`],
  'hand-coins': [HandCoins, msg`Denaro`],
  'chart-column': [ChartColumn, msg`Grafico`],
  scale: [Scale, msg`Bilancia`],
  landmark: [Landmark, msg`Banca`],
  briefcase: [Briefcase, msg`Lavoro`],
  folder: [Folder, msg`Cartella`],
  'file-text': [FileText, msg`Documento`],
  clipboard: [Clipboard, msg`Appunti`],
  'list-checks': [ListChecks, msg`Elenco`],
  calendar: [Calendar, msg`Calendario`],
  clock: [Clock, msg`Orologio`],
  mail: [Mail, msg`Posta`],
  phone: [Phone, msg`Telefono`],
  megaphone: [Megaphone, msg`Annunci`],
  send: [Send, msg`Invio`],
  globe: [Globe, msg`Mondo`],
  monitor: [Monitor, msg`Schermo`],
  wrench: [Wrench, msg`Assistenza`],
  hammer: [Hammer, msg`Cantiere`],
  key: [Key, msg`Chiave`],
  shield: [Shield, msg`Protezione`],
  target: [Target, msg`Obiettivo`],
  flag: [Flag, msg`Bandiera`],
  star: [Star, msg`Stella`],
  heart: [Heart, msg`Cuore`],
  zap: [Zap, msg`Energia`],
  lightbulb: [Lightbulb, msg`Idee`],
  palette: [Palette, msg`Grafica`],
  image: [Image, msg`Immagini`],
  camera: [Camera, msg`Fotografia`],
  'book-open': [BookOpen, msg`Libro`],
  'graduation-cap': [GraduationCap, msg`Formazione`],
  presentation: [Presentation, msg`Presentazione`],
  'map-pin': [MapPin, msg`Luogo`],
  house: [House, msg`Casa`],
  utensils: [Utensils, msg`Cucina`],
  coffee: [Coffee, msg`Caffè`],
  leaf: [Leaf, msg`Ambiente`],
  gift: [Gift, msg`Regalo`],
  sun: [Sun, msg`Sole`]
}
const NONE = 'none'
const COLORS: Record<TeamColor | typeof NONE, [string, MessageDescriptor]> = {
  none: ['text-foreground', msg`Nessun colore`],
  gray: ['text-team-gray', msg`Grigio`],
  red: ['text-team-red', msg`Rosso`],
  orange: ['text-team-orange', msg`Arancio`],
  ochre: ['text-team-ochre', msg`Ocra`],
  sky: ['text-team-sky', msg`Azzurro`],
  blue: ['text-team-blue', msg`Blu`],
  violet: ['text-team-violet', msg`Viola`],
  pink: ['text-team-pink', msg`Rosa`]
}
const PER_ROW = 8
const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

/** Il segno della squadra: 18 px; `boxed` lo mette nel riquadro da 28 tinto del suo colore, `large` lo riempie (la pagina della squadra). */
export function TeamMark({ icon, color, boxed, large, className }: TeamLook & { boxed?: boolean; large?: boolean; className?: string }): ReactNode {
  const tint = COLORS[teamColorOf(color) ?? NONE][0]
  const mark = <Icon icon={ICONS[teamIconOf(icon) ?? 'users'][0]} strokeWidth={1.7} className={cn('shrink-0', large && 'size-6.5', !boxed && tint, !boxed && className)} />
  return boxed ? <span className={cn('grid size-7 shrink-0 place-items-center rounded-control bg-current/12', tint, className)}>{mark}</span> : mark
}

/** Quello che sta nel pannello: ricerca, icone, colori e ritorno a come nasce una squadra. */
export function TeamLookChoice({ icon, color, onChange, error }: TeamLook & { onChange(look: TeamLook): void; error?: ReactNode }): ReactNode {
  const { t, i18n } = useLingui()
  const [query, setQuery] = useState('')
  const grid = useRef<HTMLDivElement>(null)
  const found = TEAM_ICONS.filter((i) => plain(i18n._(ICONS[i][1])).includes(plain(query)))
  // a destra e a sinistra pensa il gruppo; su e giù si cambia riga
  const rows = (e: React.KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const all = [...(grid.current?.querySelectorAll<HTMLElement>('button') ?? [])]
    all[all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? PER_ROW : -PER_ROW)]?.focus()
  }
  return (
    <div className="flex flex-col gap-nav-inset">
      <SearchField compact value={query} onChange={setQuery} ariaLabel={t`Cerca icone`} placeholder={t`Cerca icone`} testId="team-icon-search" />
      <div className="-mx-2 h-49 overflow-y-auto scroll-thin [scrollbar-gutter:stable_both-edges]">
        {found.length === 0 && <Text size="small" tone="muted" className="px-3 py-2"><Trans>Nessuna icona con questo nome</Trans></Text>}
        <ToggleGroup.Root ref={grid} type="single" aria-label={t`Icona`} value={teamIconOf(icon) ?? 'users'} onKeyDownCapture={rows}
          onValueChange={(v) => { if (v) onChange({ icon: teamIconOf(v) }) }}
          className={cn('mx-auto grid w-71 grid-cols-8 gap-1', COLORS[teamColorOf(color) ?? NONE][0])}>
          {found.map((i) => (
            <ToggleGroup.Item key={i} value={i} aria-label={i18n._(ICONS[i][1])} title={i18n._(ICONS[i][1])}
              className="grid size-control place-items-center rounded-control transition-colors hover:bg-accent data-[state=on]:bg-current/14">
              <Icon icon={ICONS[i][0]} strokeWidth={1.7} />
            </ToggleGroup.Item>
          ))}
        </ToggleGroup.Root>
      </div>
      <ToggleGroup.Root type="single" aria-label={t`Colore`} value={teamColorOf(color) ?? NONE}
        onValueChange={(v) => { if (v) onChange({ color: teamColorOf(v) }) }}
        className="flex justify-between border-t px-seg-pad pt-2 pb-seg-pad">
        {([NONE, ...TEAM_COLORS] as const).map((c) => (
          <ToggleGroup.Item key={c} value={c} aria-label={i18n._(COLORS[c][1])} title={i18n._(COLORS[c][1])}
            className="grid size-7 place-items-center rounded-full transition-colors hover:bg-accent data-[state=on]:inset-ring-2 data-[state=on]:inset-ring-foreground">
            {c === NONE
              ? <span className="size-4 rounded-full border border-muted-foreground" style={{ background: 'linear-gradient(135deg, transparent 46%, var(--muted-foreground) 46% 54%, transparent 54%)' }} />
              : <span className={cn('size-4 rounded-full bg-current', COLORS[c][0])} />}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>
      {error && <Text size="small" tone="destructive" role="alert" className="px-nav-inset">{error}</Text>}
      <button type="button" className="flex h-row-side w-full shrink-0 items-center justify-center rounded-control text-body transition-colors hover:bg-accent"
        onClick={() => onChange({ icon: null, color: null })}>
        <Trans>Ripristina icona e colore</Trans>
      </button>
    </div>
  )
}

/** Il pannello, aperto da `children`: il segno accanto al nome (`TeamLookButton`) o un bottone. */
export function TeamLookPicker({ children, defaultOpen, align = 'start', ...choice }: TeamLook & {
  onChange(look: TeamLook): void
  error?: ReactNode
  align?: 'start' | 'end'
  defaultOpen?: boolean
  children: ReactElement
}): ReactNode {
  const { t } = useLingui()
  return (
    <Popover.Root defaultOpen={defaultOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align} alignOffset={align === 'start' ? -4 : 0} sideOffset={3} collisionPadding={12} aria-label={t`Icona e colore della squadra`} data-testid="team-look"
          className="z-50 w-79 rounded-menu border border-input bg-popover p-nav-inset pb-label-gap text-popover-foreground shadow-menu outline-hidden">
          <TeamLookChoice {...choice} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Il segno che si clicca, accanto al nome: 32 px con il riquadro da 28 dentro. */
export function TeamLookButton({ icon, color, ...rest }: TeamLook & Omit<React.ComponentProps<'button'>, 'color'>): ReactNode {
  const { t } = useLingui()
  return (
    <button type="button" aria-label={t`Icona e colore della squadra`} title={t`Cambia icona e colore`} {...rest}
      className="no-drag grid size-control shrink-0 cursor-pointer place-items-center rounded-button transition-colors hover:bg-accent">
      <TeamMark icon={icon} color={color} boxed />
    </button>
  )
}
