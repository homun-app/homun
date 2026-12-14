// Fase 19b (T4.3): la scheda ATTIVITÀ del pannello «Computer» — il feed di
// ciò che il bot ha fatto sul suo computer, dal vivo e nello storico: ogni
// comando (dalla tabella shell_jobs) con lo stato e la coda dell'output, e
// ogni azione sui file. L'elenco si ricarica a ogni evento
// computer-activity di quel bot; la coda di un comando IN CORSO si rilegge
// ogni 1,5 s finché la voce è espansa e la scheda visibile.
//
// Fase design (DS4): lo schema del pannello (RightPanel), ripetuto nella
// scheda. Il FEED che scorre è largo quanto il pannello — la barra sta sul
// bordo — col margine DENTRO (PageColumn inset="panel-scroll"), come il corpo
// del pannello; la riga d'errore sta ferma sopra, sulle stesse linee L e R.
//
// Fase comandi leggibili (C3–C6): la riga dice cosa ha fatto il bot, non il
// comando grezzo. Il titolo è la descrizione del modello o l'etichetta di
// ripiego (lib/activity-row, la stessa funzione del Riepilogo), in testo
// normale; lo stato a destra è una parola sola — «errore» in rosso, le parole
// di «ucciso · perso · scaduto» in grigio — e NIENTE quando è riuscito; chi
// l'ha fatto (un aiutante, un altro bot) sta sulla seconda riga. Le righe sono
// COMPATTE come tutte le righe del pannello (C8: 36, icona 16 su L, titolo a
// 400 — G2); solo quella con la seconda riga è alta quanto il contenuto
// (FlatRow compatta col `subtitle`). Il comando intero, il percorso, la
// dimensione e il codice di uscita stanno nel dettaglio della voce aperta (C5),
// sulla x del testo della riga. Le voci si raggruppano per giorno (C4). Il
// filtro degli errori (C6) è l'interruttore «Errori · N» nella riga delle
// sotto-schede (C8.3: lo disegna ComputerPanel, che tiene anche lo stato; qui
// arriva come `filter` e il conteggio delle voci fallite si riporta su). Ogni
// voce è FlatRow dentro un div; il clic che la apre è della riga; l'ora fila
// dritta sul bordo destro.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Terminal as TerminalIcon, FileEdit, ArrowDownToLine, ArrowUpFromLine, Upload, Download, Loader2, XCircle } from 'lucide-react'
import { api } from '../store'
import { ipcErrorMessage } from '../lib/ipc-error'
import { activityDayGroups, activityRowModel, activityStateWord, activityTitleText, isActivityError, type ActivityRowState } from '../lib/activity-row'
import { Button } from './ui/button'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'
import { FlatList, FlatRow } from './ui/flat-list'
import type { ActivityItem } from '../../../shared/types'
import { Text } from './ui/text'

/** La coda di un comando in corso si rilegge ogni 1,5 s (voce espansa + tab visibile). */
const LIVE_REFRESH_MS = 1_500

/** Il filtro della scheda (C6): tutto, o solo le voci fallite. Lo decide l'interruttore «Errori» nella riga delle sotto-schede (C8.3). */
export type ActivityFilter = 'all' | 'errors'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function ComputerActivity({ agentId, active, filter, onErrorCountChange }: {
  agentId: string
  active: boolean
  /** il filtro della scheda (C6): lo tiene ComputerPanel, dove sta l'interruttore «Errori» (C8.3) */
  filter: ActivityFilter
  /** quante voci sono fallite: serve all'interruttore «Errori · N», che sta nella riga delle sotto-schede */
  onErrorCountChange(count: number): void
}) {
  const { t, i18n } = useLingui()
  const [items, setItems] = useState<ActivityItem[]>([])
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [output, setOutput] = useState<Record<string, string>>({})
  // l'owner del bot del pannello (per gli eventi computer-activity)
  const ownerRef = useRef<string | null>(null)
  const expandedRef = useRef<string | null>(null)
  expandedRef.current = expanded
  const itemsRef = useRef<ActivityItem[]>([])
  itemsRef.current = items

  const load = useCallback(async () => {
    try {
      const r = await api.activityList(agentId)
      setError('')
      setItems(r.items)
      // l'interruttore «Errori · N» sta nella riga delle sotto-schede: riceve il conteggio da qui
      onErrorCountChange(r.items.filter(isActivityError).length)
      if (r.owner) ownerRef.current = r.owner
    } catch (e) {
      setError(ipcErrorMessage(e))
    }
  }, [agentId, onErrorCountChange])

  useEffect(() => {
    void load()
  }, [load])

  // l'elenco si ricarica a ogni evento computer-activity di quel bot
  useEffect(() => {
    const off = api.onEvent((e) => {
      if (e.type === 'computer-activity' && ownerRef.current !== null && e.ownerId === ownerRef.current) void load()
    })
    return off
  }, [load])

  // la coda di un comando IN CORSO, espanso e con la scheda visibile, si
  // rilegge ogni 1,5 s; appena la voce finisce (o si chiude), si ferma
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      const id = expandedRef.current
      if (!id) return
      const item = itemsRef.current.find((x) => x.id === id)
      if (item?.source !== 'shell' || item.status !== 'running') return
      void api
        .activityOutput(agentId, id)
        .then((r) => setOutput((o) => ({ ...o, [id]: r.text })))
        .catch(() => undefined)
      void load() // lo stato può essere cambiato
    }, LIVE_REFRESH_MS)
    return () => clearInterval(timer)
  }, [active, agentId, load])

  const toggle = async (item: ActivityItem) => {
    if (expanded === item.id) {
      setExpanded(null)
      return
    }
    setExpanded(item.id)
    // la coda (o l'errore) si legge SU RICHIESTA, al click
    try {
      const r = await api.activityOutput(agentId, item.id)
      setOutput((o) => ({ ...o, [item.id]: r.text }))
    } catch (e) {
      setOutput((o) => ({ ...o, [item.id]: ipcErrorMessage(e) }))
    }
  }

  // C6: le voci fallite. L'interruttore «Errori» non c'è con 0 errori (lo decide chi lo disegna dal
  // conteggio); se il filtro è ancora su «errori» e gli errori finiscono, si vedono tutte le voci
  const errorCount = useMemo(() => items.filter(isActivityError).length, [items])
  const groups = useMemo(
    () => activityDayGroups(filter === 'errors' && errorCount > 0 ? items.filter(isActivityError) : items),
    [items, filter, errorCount]
  )

  const kindIcon = (item: ActivityItem) => {
    switch (item.kind) {
      case 'write_file':
        return <FileEdit className="size-4 shrink-0 text-muted-foreground" />
      case 'copy_in':
        return <ArrowDownToLine className="size-4 shrink-0 text-muted-foreground" />
      case 'copy_out':
        return <ArrowUpFromLine className="size-4 shrink-0 text-muted-foreground" />
      case 'upload':
        return <Upload className="size-4 shrink-0 text-muted-foreground" />
      case 'download':
        return <Download className="size-4 shrink-0 text-muted-foreground" />
      default:
        return <TerminalIcon className="size-4 shrink-0 text-muted-foreground" />
    }
  }

  // C3: lo stato a destra — lo spinner se è in corso, la parola dello stato
  // («errore» in rosso, «ucciso · perso · scaduto» in grigio), NIENTE se è riuscito
  const statusBadge = (state: ActivityRowState) => {
    if (state === 'running') {
      return <Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex"><Loader2 className="size-4 animate-spin" aria-hidden="true" /></Text>
    }
    const word = activityStateWord(state)
    if (!word) return null
    return <Text as="span" size="caption" tone={word.tone} shrink={false}>{i18n.t(word.label)}</Text>
  }

  return (
    <div className="flex h-full flex-col">
      {error && (
        <div className="shrink-0 border-b border-border/50">
          <PageColumn inset="panel">
            <Notice
              tone="destructive"
              icon={<XCircle className="size-4" aria-hidden="true" />}
              action={<Button variant="ghost" size="sm" onClick={() => void load()}><Trans>Riprova</Trans></Button>}
            >
              {error}
            </Notice>
          </PageColumn>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin [scrollbar-gutter:stable]">
        {/* lo stesso ritmo della Libreria del pannello: dalle sotto-schede al primo titolo di giorno 16 */}
        <PageColumn inset="panel-scroll" className="flex flex-col gap-4">
          {items.length === 0 && !error && (
            <p className="py-8 text-center text-small text-muted-foreground">
              <Trans>Il bot non ha ancora usato il suo computer.</Trans>
            </p>
          )}
          {groups.length > 0 && (
            <div className="flex flex-col gap-3">
              {groups.map((g) => (
                <div key={g.key} className="flex flex-col gap-section-head">
                  {/* C4: il titolo del giorno — lo STESSO pezzo e lo stesso spazio della Libreria del pannello */}
                  <Text size="caption" tone="muted" weight="medium" shrink={false}>{typeof g.label === 'string' ? g.label : i18n.t(g.label)}</Text>
                  <FlatList bleed>
                    {g.items.map((item) => {
                      const row = activityRowModel(item, agentId)
                      // la coda è stata letta (anche vuota): finisce il «…»
                      const outputRead = Object.prototype.hasOwnProperty.call(output, item.id)
                      return (
                        <div key={item.id}>
                          <FlatRow
                            size="compact"
                            inset
                            clickable
                            testId="activity-row"
                            onClick={() => void toggle(item)}
                            leading={kindIcon(item)}
                            title={activityTitleText(row.title, (m) => i18n.t(m))}
                            subtitle={row.by ?? undefined}
                            trailing={(
                              <>
                                {statusBadge(row.state)}
                                <Text as="span" size="caption" tone="muted" shrink={false} className="w-14 text-right tabular-nums">
                                  {new Date(item.startedAt).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' })}
                                </Text>
                              </>
                            )}
                            detail={expanded === item.id ? (
                              // C5: sulla x del TESTO della riga — il blocco parte 8 px prima di L e con pl-8
                              // arriva a L + 24, dove sta il testo della riga compatta (icona 16 + gap 8)
                              <div className="flex flex-col gap-1">
                                {item.source === 'shell' ? (
                                  // il comando INTERO, in monospazio, che va a capo senza uscire dal pannello
                                  <pre className="whitespace-pre-wrap break-all font-mono text-small">{item.text}</pre>
                                ) : (
                                  // le azioni sui file: il percorso intero e la dimensione
                                  <div className="flex flex-col gap-1">
                                    <pre className="whitespace-pre-wrap break-all font-mono text-small">{item.text}</pre>
                                    {item.bytes !== null && item.bytes > 0 && <Text size="caption" tone="muted" shrink={false}>{formatSize(item.bytes)}</Text>}
                                  </div>
                                )}
                                {item.exitCode !== null && item.exitCode !== 0 && (
                                  <Text size="caption" tone="destructive" shrink={false}>{t`exit ${item.exitCode}`}</Text>
                                )}
                                {outputRead ? (
                                  output[item.id] ? <pre className="whitespace-pre-wrap break-all font-mono text-caption">{output[item.id]}</pre> : null
                                ) : item.source === 'shell' || item.status === 'error' ? (
                                  <Text size="small" tone="muted" shrink={false}>…</Text>
                                ) : null}
                              </div>
                            ) : undefined}
                          />
                        </div>
                      )
                    })}
                  </FlatList>
                </div>
              ))}
            </div>
          )}
        </PageColumn>
      </div>
    </div>
  )
}
