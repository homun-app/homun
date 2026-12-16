import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react'
import { Button } from './button'
import { Input } from './input'
import type { View } from '../../../../shared/preview-formats'

export function Tool({
  label,
  children,
  run,
  disabled,
  pressed
}: {
  label: string
  children: ReactElement
  run: () => void
  disabled?: boolean
  pressed?: boolean
}) {
  return (
    <Button
      icon
      size="sm"
      variant="ghost"
      aria-label={label}
      title={label}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={run}
    >
      {children}
    </Button>
  )
}
export function Jump({ label, value, go }: { label: string; value: number; go: (n: number) => void }) {
  const [text, set] = useState(String(value))
  useEffect(() => set(String(value)), [value])
  function commit() {
    const n = Number(text)
    set(String(value))
    if (Number.isSafeInteger(n) && n > 0 && n !== value) go(n)
  }
  return (
    <label className="flex items-center gap-1">
      {label}
      <Input
        className="w-20"
        inputMode="numeric"
        value={text}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
        onBlur={commit}
      />
    </label>
  )
}
export function Tools({
  state,
  change,
  search,
  status,
  find,
  children
}: {
  state: View
  change: (patch: Partial<View>) => void
  search?: string
  status?: string
  find?: (step: number) => void
  children?: ReactNode
}) {
  const { t } = useLingui()
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!search) return
    const listener = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && !document.querySelector('[role=dialog]')) {
        e.preventDefault()
        ref.current?.select()
      }
    }
    window.addEventListener('keydown', listener, true)
    return () => window.removeEventListener('keydown', listener, true)
  }, [search])
  return (
    <div className="flex flex-wrap items-center gap-1 px-3 pb-2 text-small">
      {children}
      {search && find && (
        <>
          <Input
            ref={ref}
            type="search"
            className="min-w-28 flex-1"
            placeholder={search}
            aria-label={search}
            value={state.query}
            onChange={(e) => change({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') find(e.shiftKey ? -1 : 1)
            }}
          />
          <span role="status" className="text-caption text-muted-foreground">
            {status}
          </span>
          <Tool label={t`Risultato precedente`} disabled={!state.query.trim()} run={() => find(-1)}>
            <ChevronUp className="size-4" />
          </Tool>
          <Tool label={t`Risultato successivo`} disabled={!state.query.trim()} run={() => find(1)}>
            <ChevronDown className="size-4" />
          </Tool>
        </>
      )}
      <div className="ml-auto flex items-center">
        <Tool label={t`Riduci zoom`} disabled={state.zoom <= 40} run={() => change({ zoom: state.zoom - 20 })}>
          <Minus className="size-4" />
        </Tool>
        <span className="w-12 text-center">{state.zoom}%</span>
        <Tool label={t`Ingrandisci`} disabled={state.zoom >= 400} run={() => change({ zoom: state.zoom + 20 })}>
          <Plus className="size-4" />
        </Tool>
      </div>
    </div>
  )
}
