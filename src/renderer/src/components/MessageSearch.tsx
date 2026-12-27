import { Button } from './ui/button'
import { ListRow } from './ui/list-row'
import { Text } from './ui/text'
import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { api, useStore } from '../store'
import { searchMessages, sources, type Hit } from '../lib/message-search'

export function MessageSearch({ query, close, back }: { query: string; close(): void; back(): void }) {
  const { t } = useLingui()
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchMessages>>>()
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  useEffect(() => () => { generation.current++ }, [])
  const run = async () => {
    const request = ++generation.current
    const { agents, groups } = useStore.getState()
    setBusy(true)
    setResults(undefined)
    const result = await searchMessages(api, sources(agents, groups), query, () => request !== generation.current)
    if (request === generation.current) {
      setBusy(false)
      setResults(result)
    }
  }
  const jump = (hit: Hit) => {
    const store = useStore.getState()
    if (!sources(store.agents, store.groups).some(s => s.id === hit.id)) {
      void run()
      return
    }
    close()
    if (typeof hit.id === 'number') store.openGroup(hit.id, hit.post)
    else void store.select(hit.id, hit.post)
  }
  return <div className="no-drag mt-1" onKeyDown={event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    generation.current++
    setBusy(false)
    setResults(undefined)
    back()
  }}>
    <Button type="button" variant="link" size="sm"
      data-testid="search-messages" onClick={() => {
        if (!busy) void run()
        else { generation.current++; setBusy(false) }
      }}>{busy ? t`Annulla ricerca` : t`Cerca nei messaggi`}</Button>
    <Text as="div" size="caption" tone="muted" role="status">
      {busy && t`Ricerca in corso…`}
      {results && (results.more ? t`I 25 messaggi più recenti` : results.hits.length ?
        t`Messaggi trovati · ${results.hits.length}` : !results.incomplete && t`Nessun messaggio trovato`)}
      {results?.incomplete && <div>{t`Alcune chat non sono disponibili. Riprova.`}</div>}
    </Text>
    <div className="max-h-72 overflow-y-auto scroll-thin">
      {results?.hits.map(hit => <ListRow key={typeof hit.id + hit.id + ':' + hit.post}
        testId="message-hit" onClick={() => jump(hit)}
        titolo={typeof hit.id === 'number' ? t`Squadra` + ' · ' + hit.name : hit.name}
        preview sottotitolo={<span dir="auto">{hit.preview}</span>} />)}
    </div>
  </div>
}
