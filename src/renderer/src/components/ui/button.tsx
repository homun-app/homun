// Shared actions use a single radius across roles, sizes and surfaces.
// Le misure sono quelle dei mockup approvati il 27 dicembre 2026: alti 32, raggio 9, un bordo
// sottile. Solo il primario è pieno; elimina è rosso nella PAROLA, non nel fondo.
// `icon` fa un quadrato di 32 col raggio 8, senza bordo: è per i bottoni con la sola icona, che
// hanno un nome accessibile (aria-label).
// L'anello del fuoco SOLO da tastiera (focus-visible:): la variante è
// ridefinita in styles.css (B5) per non scattare dopo un clic del mouse. Una
// classe `focus:` scatterebbe su ogni fuoco, e la guardia lo vieta.
// cva COMPONE le classi per variante; la fusione — l'ultima vince, sui token di
// DS1 come sulla scala di Tailwind — la fa cn, che li conosce.
import * as React from 'react'
import { Slot } from 'radix-ui'
import { cva } from 'class-variance-authority'
import { cn } from '../../lib/utils'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'link'
export type ButtonSize = 'sm' | 'md'
/** Dove STA il bottone. Oggi non cambia niente: è uguale ovunque; il nome resta per chi lo passa già. */
export type ButtonSurface = 'page' | 'card'

export interface ButtonVariantProps {
  variant?: ButtonVariant
  size?: ButtonSize
  surface?: ButtonSurface
  /** solo icona: quadrato quanto alto, nessun respiro laterale; l'icona dentro è 18 px */
  icon?: boolean
}

const buttonClasses = cva(
  [
    'inline-flex rounded-button border border-transparent shrink-0 cursor-pointer items-center justify-center gap-btn-gap whitespace-nowrap font-normal transition-colors',
    'disabled:pointer-events-none disabled:opacity-45 disabled:aria-busy:opacity-100',
    '[&_svg]:size-icon [&_svg]:shrink-0',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
  ],
  {
    variants: {
      variant: {
        primary: 'border-primary bg-primary text-primary-foreground hover:bg-primary-hover font-medium text-body',
        secondary: 'border-input text-foreground hover:bg-accent text-body',
        ghost: 'text-foreground hover:bg-accent text-body',
        destructive: 'border-input text-destructive hover:bg-accent text-body',
        // il bottone di PAROLE: un'azione dentro una frase, con la taglia del testo intorno e una riga sotto
        link: 'text-inherit border-0 border-b border-muted-foreground hover:border-foreground'
      },
      // una sola altezza; i due nomi restano finché ci sono chiamate che li distinguono
      size: { sm: 'h-control-sm', md: 'h-control' },
      surface: { page: '', card: '' },
      icon: { true: 'rounded-control', false: '' }
    },
    compoundVariants: [
      { icon: false, class: 'px-btn-inset' },
      { size: 'sm', icon: true, class: 'w-control-sm' },
      { size: 'md', icon: true, class: 'w-control' },
      { variant: 'ghost', icon: true, class: 'text-muted-foreground' },
      { variant: 'link', class: 'inline h-auto rounded-none px-0 whitespace-normal' }
    ],
    defaultVariants: { variant: 'primary', size: 'md', icon: false }
  }
)

/** Shared classes for buttons and links rendered as actions. */
export function buttonVariants({ variant = 'primary', size = 'md', icon = false, surface = 'page', className }: ButtonVariantProps & { className?: string } = {}): string {
  return cn(buttonClasses({ variant, size, icon, surface }), className)
}

export function Button({
  variant = 'primary',
  size = 'md',
  icon = false,
  surface = 'page',
  asChild = false,
  type,
  className,
  children,
  ...props
}: React.ComponentProps<'button'> & ButtonVariantProps & {
  /** rende il figlio (un link, un componente di routing) con le classi e le prop del bottone */
  asChild?: boolean
} & (
  | { icon: true; 'aria-label': string; children: React.ReactElement }
  | { icon?: false }
)) {
  const Comp = asChild ? Slot.Root : 'button'
  // type="button" quando non è dato: il default di HTML è submit, e dentro un
  // form (il campo di scrittura) un bottone senza tipo INVIA. Con asChild il
  // default lo riceve solo un figlio <button>: un link non ha un tipo.
  const isButton = !asChild || (React.isValidElement(children) && children.type === 'button')
  return (
    <Comp
      data-slot="button"
      type={type ?? (isButton ? 'button' : undefined)}
      className={cn(buttonVariants({ variant, size, icon, surface }), className)}
      {...props}
    >
      {children}
    </Comp>
  )
}
