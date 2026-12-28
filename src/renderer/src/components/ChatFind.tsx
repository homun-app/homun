import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useLingui } from '@lingui/react/macro'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useStore } from '../store'
import { Button } from './ui/button'
import { FloatingSearch } from './ui/floating-search'
import { Text } from './ui/text'
import { SearchField } from './ui/search-field'

import { findRanges, revealMatch } from '../lib/chat-find'

type Props = {
  bar: RefObject<HTMLDivElement | null>
  view: RefObject<HTMLDivElement | null>
  composer: RefObject<HTMLTextAreaElement | null>
  /** told when the search opens and closes: the chat puts every word on the page */
  onOpen?(open: boolean): void
}

export function ChatFind({ view, composer, bar, onOpen }: Props) {
  const { t } = useLingui()
  const blocked = useStore(s => s.openLibraryId !== null || s.openSubagentId !== null || s.openTaskId !== null ||
    s.activityOpen || s.approvalsOpen || s.approvalsQueueOpen || s.pluginOpen || s.settingsOpen || s.botSheetOpen)
  const [query, setQuery] = useState<string | null>(null)
  const origin = useRef(0)
  const offsets = useRef(new Map<HTMLElement, ScrollToOptions>())
  const searching = query !== null && !blocked
  useLayoutEffect(() => {
    onOpen?.(searching)
    return () => onOpen?.(false)
  }, [searching])
  useLayoutEffect(() => {
    if (!searching) return
    const saved = offsets.current
    return () => {
      for (const [box, position] of saved) box.scrollTo(position)
      saved.clear()
    }
  }, [searching])
  const [results, setResults] = useState<{ hits: Range[], index: number }>({ hits: [], index: 0 })
  const { hits, index } = results

  function close() {
    setQuery(null)
    if (view.current) view.current.scrollTop = origin.current
    composer.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (blocked) {
      setQuery(null)
      return
    }
    const shortcut = (event: KeyboardEvent) => {
      if (!view.current || event.defaultPrevented || event.isComposing || document.querySelector('[aria-modal=true]')) return
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        if (query === null) {
          origin.current = view.current?.scrollTop ?? 0
          setQuery('')
        } else bar.current?.querySelector('input')?.select()
      } else if (event.key === 'Escape' && query !== null) {
        event.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [blocked, query, view, composer, bar])

  useLayoutEffect(() => {
    const root = view.current
    if (!root || query === null || !query.trim()) {
      setResults({ hits: [], index: 0 })
      return
    }
    setResults({ hits: findRanges(root, query), index: 0 })
    let timer: number | undefined
    const changes = new MutationObserver(() => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        const hits = findRanges(root, query)
        setResults(previous => {
          const selected = previous.hits[previous.index]
          const same = hits.findIndex(r => r.startContainer === selected?.startContainer && r.startOffset === selected.startOffset)
          return { hits, index: same >= 0 ? same : Math.max(0, Math.min(previous.index, hits.length - 1)) }
        })
      }, 180)
    })
    changes.observe(root, { subtree: true, childList: true, characterData: true })
    return () => { changes.disconnect(); window.clearTimeout(timer) }
  }, [query, view])

  useLayoutEffect(() => {
    const selected = hits[index]
    const root = view.current
    if (!selected || !root) return
    const matches = new Highlight()
    for (const hit of hits) matches.add(hit)
    CSS.highlights.set('chat-hits', matches)
    CSS.highlights.set('chat-selected', new Highlight(selected))
    revealMatch(root, selected, offsets.current)
    return () => {
      CSS.highlights.delete('chat-hits')
      CSS.highlights.delete('chat-selected')
    }
  }, [hits, index, view])

  if (query === null || blocked) return null
  const move = (delta: number) => {
    if (hits.length) setResults({ hits, index: (index + delta + hits.length) % hits.length })
  }
  return (
    <FloatingSearch ref={bar} data-testid="chat-find" className="chat-find-bar"
      onKeyDown={e => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) {
          e.preventDefault()
          move(e.shiftKey ? -1 : 1)
        }
      }}>
      <SearchField compact autoFocus value={query} onChange={setQuery} className="min-w-0 w-48"
        placeholder={t`Cerca nella chat`} ariaLabel={t`Cerca nella chat`} />
      <Text as="span" size="small" tone="muted" className="mx-1 tabular-nums" aria-live="polite">
        {query.trim() && (hits.length ? `${index + 1}/${hits.length}` : '0/0')}
      </Text>
      <Button variant="ghost" size="sm" icon aria-label={t`Precedente`} disabled={!hits.length} onClick={() => move(-1)}><ChevronUp className="size-4" /></Button>
      <Button variant="ghost" size="sm" icon aria-label={t`Successivo`} disabled={!hits.length} onClick={() => move(1)}><ChevronDown className="size-4" /></Button>
      <Button variant="ghost" size="sm" icon aria-label={t`Chiudi`} onClick={close}><X className="size-4" /></Button>
    </FloatingSearch>
  )
}
