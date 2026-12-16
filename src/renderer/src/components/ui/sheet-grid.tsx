import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { ArrowDown, ArrowUp, Filter, Pin, Plus, RotateCcw, Settings2, X } from 'lucide-react'
import { Button } from './button'
import { Input } from './input'
import { Select } from './select'
import { column, visibleRows, type Condition, type Order, type SheetBlock } from '../../../../shared/sheets/model'

export interface GridState {
  query: string
  conditions: Condition[]
  order?: Order
  pin: boolean
  header: boolean
  widths: number[]
  x: number
  y: number
  selection?: [number, number]
}
export function emptyGrid(): GridState {
  return { query: '', conditions: [], pin: true, header: true, widths: [], x: 0, y: 0 }
}
const rowHeight = 35
const gutter = 76
export function SheetGrid({
  block,
  initial,
  save,
  changeSeparator
}: {
  block: SheetBlock
  initial: GridState
  save: (state: GridState) => void
  changeSeparator: (sep: string) => void
}) {
  const { t } = useLingui()
  const [state, set] = useState(initial)
  const [filters, showFilters] = useState(initial.conditions.length > 0)
  const [options, showOptions] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [height, setHeight] = useState(480)
  const [jump, setJump] = useState<string>()
  const header = state.header && (block.rows.length > 1 || block.partial)
  const labels = useMemo(
    () => Array.from({ length: block.width }, (_, j) => (header && block.rows[0]?.values[j]) || column(j)),
    [block, header]
  )
  const widths = labels.map((v, j) => state.widths[j] ?? Math.min(280, Math.max(112, v.length * 9 + 40)))
  const total = gutter + widths.reduce((a, b) => a + b, 0)
  const rows = useMemo(
    () => visibleRows(block.rows.slice(Number(header)), state.query, state.conditions, state.order),
    [block, header, state.query, state.conditions, state.order]
  )
  const start = Math.max(0, Math.floor(state.y / rowHeight) - 3)
  const selected = state.selection
  const current = selected && rows[selected[0]]
  const patch = (changes: Partial<GridState>) => set((prev) => ({ ...prev, ...changes }))
  const reset = (changes: Partial<GridState>) => {
    view.current?.scrollTo(0, 0)
    patch({ selection: undefined, x: 0, y: 0, ...changes })
  }
  useLayoutEffect(() => {
    save(state)
  }, [state, save])
  useLayoutEffect(() => {
    const el = view.current!
    const observer = new ResizeObserver(() => setHeight(el.clientHeight))
    observer.observe(el)
    el.scrollTo(initial.x, initial.y)
    const find = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'f' &&
        !document.querySelector('[role=dialog]')
      ) {
        event.preventDefault()
        input.current?.select()
      }
    }
    document.addEventListener('keydown', find)
    return () => {
      observer.disconnect()
      document.removeEventListener('keydown', find)
    }
  }, [])
  // A new selection opens the value strip. Keep the row visible after that
  // layout change and when the window narrows, without stealing keyboard focus.
  useLayoutEffect(() => {
    const el = view.current
    if (!el || !selected || !current) return
    const top = selected[0] * rowHeight
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + 2 * rowHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = top + 2 * rowHeight - el.clientHeight
  }, [height, selected, current])
  function go(r: number, c: number) {
    const el = view.current
    if (!el || !rows.length) return
    r = Math.min(rows.length - 1, Math.max(0, r))
    c = Math.min(labels.length - 1, Math.max(0, c))
    const left = widths.slice(0, c).reduce((a, b) => a + b, 0)
    if (r * rowHeight < el.scrollTop) el.scrollTop = r * rowHeight
    if ((r + 2) * rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = (r + 2) * rowHeight - el.clientHeight
    const pinned = state.pin && c > 0 ? widths[0] : 0
    if (left < el.scrollLeft + pinned) el.scrollLeft = left - pinned
    else if (gutter + left + widths[c] > el.scrollLeft + el.clientWidth)
      el.scrollLeft = gutter + left + widths[c] - el.clientWidth
    patch({ selection: [r, c] })
    el.focus({ preventScroll: true })
  }
  const ops = [t`Contiene`, t`Uguale a`, t`Maggiore di`, t`Minore di`, t`Vuota`]
  const add = () => reset({ conditions: [...state.conditions, { col: 0, op: 'contains', value: '' }] })
  const position = (j: number) => (state.pin && j === 0 ? { position: 'sticky' as const, left: gutter, zIndex: 1 } : {})
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1 px-3 pb-2">
        <Input
          ref={input}
          type="search"
          className="h-control-sm min-w-32 flex-1"
          aria-label={t`Cerca`}
          placeholder={block.partial ? t`Cerca nel blocco…` : t`Cerca nel foglio…`}
          value={state.query}
          onChange={(e) => reset({ query: e.target.value })}
        />
        <Button
          size="sm"
          variant="secondary"
          aria-pressed={filters}
          onClick={() => {
            if (!filters && !state.conditions.length) add()
            showFilters(!filters)
          }}
        >
          <Filter className="size-4" />
          {t`Filtri`}
        </Button>
        <Button
          size="sm"
          icon
          variant={state.pin ? 'secondary' : 'ghost'}
          aria-pressed={state.pin}
          aria-label={t`Blocca prima colonna`}
          title={t`Blocca prima colonna`}
          onClick={() => patch({ pin: !state.pin })}
        >
          <Pin className="size-4" />
        </Button>
        <Button
          size="sm"
          icon
          variant="ghost"
          aria-label={t`Opzioni di lettura`}
          title={t`Opzioni di lettura`}
          onClick={() => showOptions(!options)}
        >
          <Settings2 className="size-4" />
        </Button>
        <Button
          size="sm"
          icon
          variant="ghost"
          aria-label={t`Azzera filtri e ordine`}
          title={t`Azzera filtri e ordine`}
          onClick={() => {
            reset({ query: '', conditions: [], order: undefined })
            showFilters(false)
          }}
        >
          <RotateCcw className="size-4" />
        </Button>
      </div>
      {options && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2 text-small">
          <label>
            <input
              type="checkbox"
              checked={header}
              disabled={block.partial || block.rows.length < 2}
              onChange={() => reset({ header: !header })}
            />{' '}
            {t`Prima riga come intestazione`}
          </label>
          {block.separator && (
            <Select
              className="h-control-sm w-auto"
              aria-label={t`Separatore`}
              value={block.separator}
              onChange={(e) => changeSeparator(e.target.value)}
            >
              <option value=";">;</option>
              <option value=",">,</option>
              <option value="|">|</option>
              <option value={'\t'}>Tab</option>
            </Select>
          )}
        </div>
      )}
      {filters && (
        <div className="max-h-40 overflow-auto px-3 pb-2">
          {state.conditions.map((rule, k) => {
            const update = (v: Partial<Condition>) =>
              reset({ conditions: state.conditions.map((c, index) => (index === k ? { ...c, ...v } : c)) })
            return (
              <div key={k} className="mb-1 flex gap-1">
                <Select
                  className="h-control-sm flex-1"
                  aria-label={t`Colonna`}
                  value={rule.col}
                  onChange={(e) => update({ col: Number(e.target.value) })}
                >
                  {labels.map((v, j) => (
                    <option key={j} value={j}>
                      {column(j)} · {v}
                    </option>
                  ))}
                </Select>
                <Select
                  className="h-control-sm flex-1"
                  aria-label={t`Condizione`}
                  value={rule.op}
                  onChange={(e) => update({ op: e.target.value as Condition['op'] })}
                >
                  {['contains', 'equals', 'gt', 'lt', 'empty'].map((op, j) => (
                    <option key={op} value={op}>
                      {ops[j]}
                    </option>
                  ))}
                </Select>
                {rule.op !== 'empty' && (
                  <Input
                    className="h-control-sm flex-1"
                    aria-label={t`Valore`}
                    value={rule.value}
                    onChange={(e) => update({ value: e.target.value })}
                  />
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  icon
                  aria-label={t`Rimuovi condizione`}
                  onClick={() => reset({ conditions: state.conditions.filter((_, index) => index !== k) })}
                >
                  <X className="size-4" />
                </Button>
              </div>
            )
          })}
          <Button size="sm" variant="ghost" onClick={add}>
            <Plus className="size-4" />
            {t`Aggiungi condizione`}
          </Button>
        </div>
      )}
      {current && selected && (
        <div className="max-h-20 overflow-auto border-t px-3 py-1 text-small whitespace-pre-wrap break-all select-text">
          <b>
            {column(selected[1])}
            {current.id}
          </b>{' '}
          {current.values[selected[1]]}
        </div>
      )}
      <div
        ref={view}
        className="min-h-0 flex-1 overflow-auto border-y text-small outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
        role="grid"
        tabIndex={0}
        aria-label={t`Dati del foglio`}
        aria-rowcount={rows.length + 1}
        aria-colcount={labels.length + 1}
        onScroll={(e) => patch({ x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop })}
        onKeyDown={(e) => {
          const [r, c] = state.selection ?? [Math.floor(state.y / rowHeight), 0]
          const page = Math.max(1, Math.floor(height / rowHeight) - 1)
          const moves: Record<string, [number, number]> = {
            ArrowDown: [r + 1, c],
            ArrowUp: [r - 1, c],
            ArrowLeft: [r, c - 1],
            ArrowRight: [r, c + 1],
            PageDown: [r + page, c],
            PageUp: [r - page, c],
            Home: [0, 0],
            End: [rows.length - 1, labels.length - 1]
          }
          if (moves[e.key]) {
            e.preventDefault()
            go(...moves[e.key])
          }
          if ((e.ctrlKey || e.metaKey) && e.key === 'c' && current && selected && !window.getSelection()?.toString()) {
            e.preventDefault()
            void navigator.clipboard.writeText(current.values[selected[1]] ?? '')
          }
        }}
      >
        <div className="relative" style={{ width: total, height: (rows.length + 1) * rowHeight }}>
          <div
            role="row"
            className="sticky top-0 z-20 flex bg-muted text-muted-foreground"
            style={{ height: rowHeight }}
          >
            <div
              role="columnheader"
              className="sticky left-0 z-10 flex items-center justify-center bg-muted"
              style={{ width: gutter }}
            >
              #
            </div>
            {labels.map((v, j) => (
              <div
                key={j}
                role="columnheader"
                className="relative flex items-center border-l bg-muted"
                style={{ width: widths[j], ...position(j) }}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center px-2 text-left"
                  title={v}
                  onClick={() =>
                    reset({
                      order: { col: j, direction: state.order?.col === j && state.order.direction === 1 ? -1 : 1 }
                    })
                  }
                >
                  <span className="truncate">{v}</span>
                  {state.order?.col === j &&
                    (state.order.direction === 1 ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />)}
                </button>
                <span
                  className="h-full w-2 cursor-col-resize touch-none"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                    const next = [...widths]
                    next[j] = Math.min(
                      640,
                      Math.max(80, e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left)
                    )
                    patch({ widths: next })
                  }}
                />
              </div>
            ))}
          </div>
          {rows.slice(start, start + Math.ceil(height / rowHeight) + 7).map((row, idx) => {
            const r = start + idx
            return (
              <div
                key={row.id}
                role="row"
                aria-rowindex={r + 2}
                className="absolute flex border-b bg-background even:bg-card"
                style={{ top: (r + 1) * rowHeight, height: rowHeight }}
              >
                <div
                  role="rowheader"
                  className="sticky left-0 z-10 flex items-center justify-center bg-muted text-caption text-muted-foreground"
                  style={{ width: gutter }}
                >
                  {row.id}
                </div>
                {labels.map((_, j) => (
                  <div
                    key={j}
                    role="gridcell"
                    title={row.values[j]}
                    aria-selected={selected?.[0] === r && selected[1] === j}
                    className="flex items-center border-l bg-inherit px-2 aria-selected:bg-muted aria-selected:ring-2 aria-selected:ring-inset aria-selected:ring-ring"
                    style={{ width: widths[j], ...position(j) }}
                    onClick={() => go(r, j)}
                  >
                    <span className="truncate select-text">{row.values[j]}</span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
        {!rows.length && <p className="p-4 text-muted-foreground">{t`Nessuna riga da mostrare.`}</p>}
      </div>
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-caption text-muted-foreground">
        <span role="status">
          {rows.length} / {block.rows.length - Number(header)}
        </span>
        <label className="flex items-center gap-2">
          {t`Posizione`}
          <Input
            className="h-control-sm w-24"
            inputMode="numeric"
            value={jump ?? String(selected ? selected[0] + 1 : Math.floor(state.y / rowHeight) + 1)}
            onBlur={() => setJump(undefined)}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setJump(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                go((parseInt(e.currentTarget.value, 10) || 1) - 1, 0)
                setJump(undefined)
              }
            }}
          />
        </label>
      </div>
    </div>
  )
}
