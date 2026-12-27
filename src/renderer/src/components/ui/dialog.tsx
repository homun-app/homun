import * as React from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Trans } from '@lingui/react/macro'
import { X } from './glyphs'
import { cn } from '../../lib/utils'

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-veil',
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  full = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  /** the dialog is the whole window (Settings): no frame, no zoom, and its own columns lay it out */
  full?: boolean
}) {
  const contentRef = React.useRef<HTMLDivElement>(null)
  const closeRef = React.useRef<HTMLButtonElement>(null)

  // S3 (fase spazi): il ✕ allineato al centro verticale del titolo (±1), non in un angolo a misura propria
  React.useLayoutEffect(() => {
    if (!showCloseButton) return
    const align = (): void => {
      const content = contentRef.current
      const close = closeRef.current
      if (!content || !close) return
      const title = content.querySelector<HTMLElement>('[data-slot="dialog-title"]')
      if (!title || title.classList.contains('sr-only')) return
      const cr = content.getBoundingClientRect()
      const tr = title.getBoundingClientRect()
      const xr = close.getBoundingClientRect()
      if (!tr.height || !xr.height) return
      const top = Math.round((tr.top - cr.top) + tr.height / 2 - xr.height / 2)
      close.style.top = `${top}px`
    }
    align()
    const raf = requestAnimationFrame(align)
    return () => cancelAnimationFrame(raf)
  }, [showCloseButton, children])

  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={contentRef}
        data-slot="dialog-content"
        className={cn(
          // fase 16b correzioni 2 (Q4): mai più alta della finestra — a
          // 900×600 «Nuova squadra» scorre invece di tagliarsi in alto.
          // fase rilascio (P0): il default di larghezza NON usa più la
          // variante sm: — `sm:max-w-lg` vinceva su qualunque max-w passato
          // dai chiamanti sopra i 640 px (le Impostazioni restavano 512 px) e
          // tailwind-merge non li considera in conflitto. Ora il default è
          // min(32rem, 100%-2rem) SENZA variante: ogni max-w del chiamante lo
          // sostituisce davvero. La colonna della griglia è minmax(0,1fr):
          // senza il minimo 0 la colonna prenderebbe la larghezza minima del
          // contenuto e «Nuovo bot» sforava in orizzontale.
          full
            // no-drag: it covers the drag bands of the columns underneath, and its own heads declare theirs
            ? 'no-drag fixed inset-0 z-50 flex h-dvh w-screen overflow-hidden bg-background outline-none'
            : 'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] w-full max-w-[min(32rem,calc(100%-2rem))] translate-x-[-50%] translate-y-[-50%] gap-card-inset overflow-y-auto scroll-thin rounded-dialog border border-input p-6 pb-5 shadow-dialog duration-200 outline-none',
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            ref={closeRef}
            data-slot="dialog-close"
            className="absolute top-2 right-2 grid size-control place-items-center rounded-control text-muted-foreground transition-colors hover:bg-accent disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:size-icon [&_svg]:shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <X className="size-4" />
            <span className="sr-only"><Trans>Chiudi</Trans></span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col text-center sm:text-left', className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-title font-semibold', className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-chat text-muted-foreground', className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger
}
