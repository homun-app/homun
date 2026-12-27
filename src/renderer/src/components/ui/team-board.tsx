import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { ArrowUp, AtSign, ChevronRight, MessageSquare, Minus, Plus, Settings2, X, MessagesSquare, Network } from 'lucide-react'
import { Button } from './button'
import { cn } from '../../lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'

export function TeamViews({ map, disabled, choose }: { map: boolean; disabled: boolean; choose(map: boolean): void }) {
  const { t } = useLingui()
  return <div className="no-drag flex min-w-0 flex-1 justify-center @max-[580px]:flex-none" role="group" aria-label={t`Chat` + ' / ' + t`Mappa`}>
    <div className="flex shrink-0 rounded-full bg-muted p-1">
      <Button size="sm" variant="ghost" aria-pressed={!map} aria-label={t`Chat`}
        className={cn(!map && 'bg-card shadow-soft')} onClick={() => choose(false)}>
        <MessagesSquare className="size-4" /><span className="@max-pill:hidden"><Trans>Chat</Trans></span>
      </Button>
      <Button size="sm" variant="ghost" aria-pressed={map} aria-label={t`Mappa`}
        disabled={disabled} className={cn(map && 'bg-card shadow-soft')} onClick={() => choose(true)}>
        <Network className="size-4" /><span className="@max-pill:hidden"><Trans>Mappa</Trans></span>
      </Button>
    </div>
  </div>
}

export function SegmentBar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap rounded-full bg-muted p-1">{children}</div>
}

export function FaceFrame({ children }: { children: ReactNode }) {
  return <span className="inline-flex shrink-0">{children}</span>
}

export type BoardMember = {
  agentId: string
  name: string
  role: string
  status: string
  waiting: boolean
  completed: boolean
  task: string
  instructions?: string
  requests: ReactNode[]
  face: ReactNode
}

export function TeamBoard({ members, coordinatorId, mission, total, pending, write, queue, openPreferences,
  draft, change, send }: {
  members: BoardMember[]
  coordinatorId: string | null
  mission?: string
  total: number
  pending: number
  write(id: string): void
  queue(): void
  openPreferences(id: string): void
  draft: string
  change(text: string): void
  send(): Promise<void>
}) {
  const { t } = useLingui()
  const [selected, select] = useState<string>()
  const [zoom, scale] = useState(100)
  const [busy, sending] = useState(false)
  const [error, failed] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const origin = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (selected) close.current?.focus()
    else origin.current?.focus()
  }, [selected])
  const lead = members.find(m => m.agentId === coordinatorId)
  const others = members.filter(m => m !== lead)
  const current = members.find(m => m.agentId === selected)
  async function submit() {
    if (busy || !draft.trim()) return
    sending(true)
    failed(false)
    try { await send() }
    catch { failed(true) }
    finally { sending(false) }
  }
  function card(m: BoardMember) {
    const { role, status, task, waiting, completed } = m
    const name = m.name
    return <article key={m.agentId} className={cn('relative flex min-w-0 flex-col rounded-surface border bg-card shadow-soft',
      waiting ? 'border-waiting' : 'border-border', m === lead && 'mx-auto w-full max-w-72')}>
      <button className="flex flex-1 flex-col gap-3 rounded-surface p-4 text-left hover:bg-muted focus-visible:ring-2"
        aria-expanded={m === current} onClick={e => { origin.current = e.currentTarget; select(m.agentId) }}>
        <span className="flex w-full items-center gap-2">
          {m.face}
          <span className="min-w-0 flex-1"><strong className="block truncate">{name}</strong>
            <span className="text-small text-muted-foreground">{role}</span></span>
          <ChevronRight className="size-4 shrink-0" />
        </span>
        <span className="line-clamp-2 min-h-10 text-small wrap-anywhere" title={task}>{task}</span>
      </button>
      <div className={cn('flex items-center justify-between border-t border-border px-3 py-1 text-small',
        waiting ? 'rounded-b-surface bg-muted text-waiting' : completed && 'text-primary dark:text-chart-2')}>
        <span>● {status}</span>
        <Button size="sm" icon variant="ghost" aria-label={t`Scrivi a ${name}`} onClick={() => write(m.agentId)}><MessageSquare className="size-4" /></Button>
      </div>
    </article>
  }

  return <section className="@container flex min-h-0 flex-1 pt-col-head text-body" data-testid="team-map"
    onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented && current) select(undefined) }}>
    <div className={cn('@container flex min-w-0 flex-1 flex-col border-t border-border', current && '@max-[620px]:hidden')}
      style={{ backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
      <div className="px-6 pt-4">
        <h2 className="font-display text-title font-semibold"><Trans>Mappa della squadra</Trans></h2>
        <div className="flex flex-wrap items-center gap-1 text-small text-muted-foreground">
          {members.length} <Trans>bot</Trans> · <Trans>Missioni</Trans> {total}
          {pending > 0 && <Button variant="ghost" size="sm" className="text-waiting" onClick={() => queue()}>
            <Trans>Da approvare</Trans> {pending}<ChevronRight className="size-4" />
          </Button>}
        </div>
      </div>
      <div className="scroll-thin flex min-h-0 flex-1 overflow-auto p-5">
        <div className="m-auto w-full max-w-3xl" style={{ zoom: zoom / 100 }}>
          {lead && card(lead)}
          {!lead && <p className="text-center"><Trans>Coordinatore non disponibile</Trans></p>}
          {others.length > 3 && lead ? (
            <div className="mx-auto max-w-2xl">
              {Array.from({ length: Math.ceil(others.length / 2) }, (_, index) => {
                const pair = others.slice(index * 2, index * 2 + 2)
                const last = index * 2 + 2 >= others.length
                return <div key={index} className="relative grid gap-6 pt-6 @min-[600px]:grid-cols-2">
                  <div aria-hidden className={cn('absolute left-1/2 w-px bg-muted-foreground/60 @max-[600px]:hidden',
                    !last ? 'inset-y-0' : pair.length === 2 ? 'top-0 bottom-[calc(50%-0.75rem)]' : 'top-0 h-6')} />
                  {pair.length === 2 && <div aria-hidden className="absolute inset-x-1/4 top-[calc(50%+0.75rem)] h-px bg-muted-foreground/60 @max-[600px]:hidden" />}
                  {pair.length === 2 ? pair.map(card)
                    : <div className="mx-auto w-full max-w-80 @min-[600px]:col-span-2">{card(pair[0]!)}</div>}
                </div>
              })}
            </div>
          ) : <>
            {lead && others.length > 0 && <div aria-hidden className="relative mx-auto h-12 @max-[600px]:h-6">
              <div className="mx-auto h-1/2 w-px bg-muted-foreground/60 @max-[600px]:h-full" />
              <div className="flex h-1/2 justify-between border-t border-muted-foreground/60 @max-[600px]:hidden"
                style={{ marginInline: others.length === 1 ? '50%' : others.length === 2 ? 'calc(25% - 4px)' : 'calc(16.6667% - 5.33px)' }}>
                {others.map(m => <span key={m.agentId} className="w-px bg-muted-foreground/60" />)}
              </div>
            </div>}
            <div className={cn('grid gap-4', others.length >= 3 ? '@min-[600px]:grid-cols-3' : others.length === 2 ? '@min-[600px]:grid-cols-2' : 'mx-auto max-w-72')}>
              {others.map(card)}
            </div>
          </>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 p-4">
        <span aria-hidden className="hidden w-32 @min-[680px]:block" />
        {error && <p role="alert" className="w-full text-center text-destructive"><Trans>Invio non riuscito. Riprova.</Trans></p>}
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-card p-1 shadow-soft @min-[680px]:max-w-md">
          <DropdownMenu><DropdownMenuTrigger asChild>
            <Button icon size="sm" variant="ghost" disabled={busy} aria-label={t`Menziona un bot`}><AtSign className="size-4" /></Button>
          </DropdownMenuTrigger><DropdownMenuContent onCloseAutoFocus={e => { e.preventDefault(); field.current?.focus() }}>
            {members.map(m => <DropdownMenuItem key={m.agentId} onSelect={() => change(draft + ' @' + m.name + ' ')}>{m.name}</DropdownMenuItem>)}
          </DropdownMenuContent></DropdownMenu>
          <input ref={field} disabled={busy} value={draft} className="min-w-0 flex-1 bg-transparent py-1 outline-none focus-visible:ring-1"
            placeholder={t`Scrivi alla squadra o menziona un bot`} aria-label={t`Messaggio dalla mappa`}
            onChange={e => change(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit() }} />
          <Button icon size="sm" disabled={busy || !draft.trim()} aria-label={t`Invia`} onClick={submit}><ArrowUp className="size-4" /></Button>
        </div>
        <div className="flex items-center rounded-full border border-border bg-card shadow-soft @max-[500px]:hidden">
          <Button size="sm" icon aria-label={t`Riduci`} variant="ghost" disabled={zoom <= 70} onClick={() => scale(zoom - 10)}><Minus className="size-4" /></Button>
          <Button size="sm" variant="ghost" onClick={() => scale(100)}>{zoom}%</Button>
          <Button size="sm" icon aria-label={t`Ingrandisci`} variant="ghost" disabled={zoom >= 140} onClick={() => scale(zoom + 10)}><Plus className="size-4" /></Button>
        </div>
      </div>
    </div>
    {current && <div className="scroll-thin w-80 space-y-5 overflow-y-auto border-l border-border p-5 @max-[620px]:w-full">
      <div className="flex items-center gap-2">{current.face}
        <div className="min-w-0 flex-1"><h3 className="truncate text-title font-semibold">{current.name}</h3>{current.role}</div>
        <Button ref={close} variant="ghost" icon aria-label={t`Chiudi`} onClick={() => select(undefined)}><X className="size-4" /></Button>
      </div>
      {mission && <div><strong><Trans>Ultima missione</Trans></strong><p className="line-clamp-4 wrap-anywhere">{mission}</p></div>}
      <p className={cn('font-medium', current.waiting && 'text-waiting')}>● {current.status}</p>
      {!!current.requests.length && <div role="list" className="space-y-3">{current.requests}</div>}
      {current.instructions && <div className="space-y-1">
        <strong className="text-small"><Trans>Istruzioni permanenti</Trans></strong>
        <p className="line-clamp-3 text-small text-muted-foreground wrap-anywhere">{current.instructions}</p>
      </div>}
      <Button variant="ghost" onClick={() => openPreferences(current.agentId)}><Settings2 className="size-4" /><Trans>Istruzioni e modello</Trans></Button>
      <Button onClick={() => write(current.agentId)}><MessageSquare className="size-4" /><Trans>Scrivi a {current.name}</Trans></Button>
    </div>}
  </section>
}
