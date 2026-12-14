// Fase 19b (T1): il pannello «Computer» del bot — quattro schede accanto
// allo schermo: Schermo (come la 19a), Terminale (solo docker), File (sempre)
// e Attività (sempre). La scheda scelta si ricorda PER BOT nello store del
// renderer; alla prima apertura si parte da Attività, che funziona in ogni
// modalità. Le schede tengono la loro SESSIONE quando si passa dall'una
// all'altra (montate, nascoste col CSS): il terminale non si chiude cambiando
// scheda — si chiude chiudendo il pannello.
//
// Fase design (DS4): DENTRO il pannello del bot la scheda è una colonna nel
// modo di PageShell, senza però lo scorrimento di colonna del pannello:
//   - la radice è un figlio diretto del pannello e riempie lo spazio che resta
//     (min-h-0 flex-1). Prima aveva un'altezza minima di 420 px DENTRO lo
//     scorrimento del pannello: in una finestra bassa (900×640) scorreva tutto
//     il pannello, sotto la testa fissa;
//   - la riga delle sotto-schede sta FERMA in testa, sulle linee L e R del
//     pannello (panel-edge + FilterChipsRow bleed);
//   - le aree che scorrono (file, attività) sono LARGHE QUANTO IL PANNELLO —
//     la barra sta sul bordo — col margine DENTRO: lo schema del pannello
//     (RightPanel), ripetuto qua.
// Le sotto-schede sono un interruttore a segmenti (Button: la scelta
// «secondary», le altre «ghost») e NON UnderlineTabs: hanno sopra, a due
// passi, le schede a sottolineatura del pannello, e due righe uguali si
// leggerebbero come una sola. Le righe di Docker sono Notice del sistema.
//
// Fase avviso-motore (AM2): in modalità box l'avviso in cima dice lo stato
// del MOTORE VERO (box:engine-status: Apple container o Docker, quello in
// uso davvero) — lo decide lib/computer-notice.ts (pura). Fino al 10/12 il
// pannello guardava Docker da solo (fase rilascio A7, quand'era l'unico
// motore): con il box sul motore di Apple e Docker Desktop chiuso diceva
// «serve Docker Desktop», che è falso. Le azioni sono quelle della riga
// «Computer dei bot» delle Impostazioni: «Accendi», «Installa il kernel»,
// «Installa», e sempre «Riprova», che rilegge lo stato.
import { useEffect, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { TriangleAlert, X } from 'lucide-react'
import { api, useStore, type ComputerTab } from '../store'
import type { EngineStatusInfo } from '../../../shared/types'
import { computerNotice } from '../lib/computer-notice'
import { BotScreen } from './BotScreen'
import { ComputerTerminal } from './ComputerTerminal'
import { ComputerFiles } from './ComputerFiles'
import { ComputerActivity, type ActivityFilter } from './ComputerActivity'
import { Button } from './ui/button'
import { FilterChipsRow, FilterChipsScelta, FilterChipsInterruttore } from './ui/filter-chips'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'
import { cn } from '../lib/utils'
import { Text } from './ui/text'

export function ComputerPanel({ agentId, onClose, embedded = false }: { agentId: string; onClose: () => void; embedded?: boolean }) {
  const { t, i18n } = useLingui()
  const panel = useStore((s) => s.computerPanel)
  const setPanel = useStore((s) => s.setComputerPanel)
  // quali schede esistono in questa modalità (Schermo: docker+rete; Terminale:
  // docker; File e Attività: sempre)
  const [hasScreen, setHasScreen] = useState(false)
  const [hasTerminal, setHasTerminal] = useState(false)
  // C8.3 (fase comandi leggibili): il filtro «Errori» è un interruttore nella riga delle
  // sotto-schede, quindi il suo stato sta qui; il conteggio delle voci fallite lo riporta la
  // scheda Comandi (ComputerActivity), che è quella che legge l'elenco
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all')
  const [activityErrors, setActivityErrors] = useState(0)
  useEffect(() => {
    void api.settingsGet<string>('sandbox.mode', 'host')
      .then(async (mode) => {
        // BX1: 'box' è il valore nuovo; 'docker' il valore storico (letto uguale)
        const box = mode === 'box' || mode === 'docker'
        setHasTerminal(box)
        if (!box) {
          setHasScreen(false)
          return
        }
        const network = await api.settingsGet<string>('sandbox.network', 'bridge')
        setHasScreen(network === 'bridge')
      })
      .catch(() => {
        setHasScreen(false)
        setHasTerminal(false)
      })
  }, [])

  // fase avviso-motore (AM2): lo stato del MOTORE, letto in modalità box
  // (lo storico 'docker' vale box; in host non serve e non c'è avviso).
  // engine resta null finché la lettura non arriva: nessun avviso — mai uno
  // inventato. Se la lettura riesce dice il motore in uso davvero; se
  // rifiuta, resta lo stato di prima (all'apertura: niente).
  const [boxMode, setBoxMode] = useState(false)
  const [engine, setEngine] = useState<EngineStatusInfo | null>(null)
  const [reading, setReading] = useState(false)
  // M10 (fase 0.3.1001): prefisso dei nomi del box di prova non valido —
  // AM2: arriva dallo stato del motore (una lettura sola)
  const [prefixInvalid, setPrefixInvalid] = useState(false)
  const readEngineStatus = (): void => {
    setReading(true)
    void api.boxEngineStatus()
      .then((st) => {
        setEngine(st)
        setPrefixInvalid(st.testPrefixInvalid)
      })
      .catch(() => undefined)
      .finally(() => setReading(false))
  }
  useEffect(() => {
    void api.settingsGet<string>('sandbox.mode', 'host').then((mode) => {
      if (mode !== 'box' && mode !== 'docker') {
        setBoxMode(false)
        return
      }
      setBoxMode(true)
      readEngineStatus()
    }).catch(() => setBoxMode(false))
  }, [])

  // le AZIONI dell'avviso sono quelle della riga «Computer dei bot» delle
  // Impostazioni (EngineSection): «Accendi» e «Installa il kernel» (BX4: il
  // kernel SOLO col SÌ esplicito), «Installa» (OB3: la STESSA preparazione
  // dello store). Mentre un'azione corre i bottoni sono disattivati; alla
  // fine lo stato si rilegge (dopo «Accendi» il motore è acceso, o non lo è).
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const boxSetup = useStore((s) => s.boxSetup)
  const boxSetupStart = useStore((s) => s.boxSetupStart)
  const runEngine = (what: 'start' | 'kernel'): void => {
    setBusy(true)
    setActionError(null)
    // il kernel si installa SOLO dopo il SÌ esplicito (la stessa conferma della riga)
    if (what === 'kernel' && !window.confirm(i18n._(msg`Installare il kernel di Linux raccomandato? Verrà scaricato da Apple (circa 1 GB).`))) {
      setBusy(false)
      return
    }
    void (what === 'start' ? api.boxEngineStart() : api.boxEngineKernelInstall())
      .then((r) => { if (!r.ok) setActionError(r.error ?? 'error') })
      .catch(() => undefined)
      .finally(() => {
        setBusy(false)
        readEngineStatus()
      })
  }
  const install = (): void => {
    setBusy(true)
    setActionError(null)
    void boxSetupStart()
      .catch(() => undefined)
      .finally(() => {
        setBusy(false)
        readEngineStatus()
      })
  }
  // l'avviso lo decide la funzione pura: dallo stato del motore (null = non
  // ancora letto) e dalla fase della preparazione (con l'errore niente «Installa»)
  const notice = boxMode ? computerNotice(engine, boxSetup?.phase ?? null) : null

  const available = (tab: ComputerTab): boolean =>
    tab === 'files' || tab === 'activity' || (tab === 'screen' ? hasScreen : hasTerminal)
  // la scheda corrente: quella del pannello se valida qui, altrimenti Attività
  const tab: ComputerTab = available(panel.tab) ? panel.tab : 'activity'
  // le schede VISITATE restano montate (sessione viva), nascoste col CSS
  const [visited, setVisited] = useState<Set<ComputerTab>>(new Set([tab]))
  useEffect(() => {
    setVisited((v) => (v.has(tab) ? v : new Set(v).add(tab)))
  }, [tab])

  const tabs: Array<{ id: ComputerTab; label: string; on: boolean }> = [
    { id: 'screen', label: t`Schermo`, on: hasScreen },
    { id: 'terminal', label: t`Terminale`, on: hasTerminal },
    { id: 'files', label: t`File`, on: true },
    { id: 'activity', label: t`Comandi`, on: true }
  ]

  return (
    // fase avviso-motore (AM3): il pannello ha un testid suo — le sonde
    // leggono l'avviso del motore DENTRO il pannello del bot
    <section
      data-testid="computer-panel"
      className={
        embedded
          ? // fase 16b (S4): dentro il pannello del bot la scheda si allarga a
            // 560 px e il contenuto riempie lo spazio che resta (DS4: è un
            // figlio diretto del pannello, vedi in cima)
            'flex min-h-0 flex-1 flex-col'
          : // fuori dal pannello (oggi nessuno la rende così): una scheda che
            // galleggia, alta dai 420 px ai sette decimi del contenitore
            'mx-5 mt-3 flex max-h-7/10 min-h-105 flex-col overflow-hidden rounded-surface border bg-card shadow-soft'
      }
    >
      {/* fase 16b correzioni (P5) + fase allineamenti (L2): in modalità embedded
          (dentro il pannello del bot) NIENTE titolo «COMPUTER DEL BOT» e NIENTE ✕,
          e le sotto-schede sono LA STESSA riga di pillole della Libreria
          (FilterChipsRow + FilterChipsScelta variant="quiet") con lo stesso
          margine laterale (`px-side-pad`) e lo stesso respiro sotto le schede
          del pannello (`py-3`). In modalità non incorporata restano titolo e ✕ */}
      <header
        className={cn(
          'flex shrink-0 items-center panel-edge pt-3 pb-4',
          !embedded && 'justify-between gap-3 border-b border-border/50'
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          {!embedded && (
            <Text size="caption" tone="muted" weight="medium" shrink={false} className="hidden sm:inline">
              <Trans>Computer del bot</Trans>
            </Text>
          )}
          <FilterChipsRow bleed={embedded}>
            {tabs.filter((x) => x.on).map((x) => (
              // sotto-schede: pillole quiet del catalogo (le sonde le cercano
              // per testo esatto fra i «button» di header, con aria-pressed/data-active)
              <FilterChipsScelta
                key={x.id}
                variant="quiet"
                active={tab === x.id}
                onSelect={() => setPanel(true, x.id)}
              >
                {x.label}
              </FilterChipsScelta>
            ))}
          </FilterChipsRow>
        </div>
        {tab === 'activity' && activityErrors > 0 && (
          // C8.3: l'interruttore «Errori · N» — UNA pillola nella riga delle sotto-schede, allineata
          // a destra col bordo su R. Si vede solo nella scheda Comandi e solo con almeno un errore:
          // tre livelli di navigazione impilati (schede · sotto-schede · filtro) andavano contro G2
          <FilterChipsInterruttore
            variant="quiet"
            className="ml-auto"
            active={activityFilter === 'errors'}
            count={activityErrors}
            onToggle={() => setActivityFilter((f) => (f === 'errors' ? 'all' : 'errors'))}
            testId="computer-activity-errors"
          >
            <Trans>Errori</Trans>
          </FilterChipsInterruttore>
        )}
        {!embedded && (
          <Button variant="ghost" size="sm" icon className="-mr-row-inset" aria-label={t`Chiudi`} title={t`Chiudi`} onClick={onClose}>
            <X className="size-4" />
          </Button>
        )}
      </header>

      {/* fase avviso-motore (AM2): lo stato del MOTORE del computer del bot —
          niente se è pronto (Apple container o Docker); le parole di Docker
          solo se il motore scelto è docker e non risponde; altrimenti le
          parole e l'azione della riga delle Impostazioni. «Riprova» c'è
          sempre: rilegge lo stato */}
      {notice && notice.kind !== 'none' && (
        <div className="shrink-0 border-b border-border/50 py-1" data-testid="computer-engine-notice">
          <PageColumn inset="panel">
            <Notice
              icon={<TriangleAlert className="size-4" aria-hidden="true" />}
              action={(
                // due bottoni al massimo (l'azione e «Riprova»): ferma sulla destra, cede il testo
                <span className="flex items-center gap-1">
                  {notice.kind === 'engine' && notice.action === 'start' && (
                    <Button size="sm" disabled={busy} data-testid="computer-engine-start" onClick={() => runEngine('start')}>
                      <Trans>Accendi</Trans>
                    </Button>
                  )}
                  {notice.kind === 'engine' && notice.action === 'kernel' && (
                    <Button size="sm" disabled={busy} data-testid="computer-engine-kernel" onClick={() => runEngine('kernel')}>
                      <Trans>Installa il kernel</Trans>
                    </Button>
                  )}
                  {notice.kind === 'engine' && notice.action === 'install' && (
                    <Button size="sm" disabled={busy} data-testid="computer-engine-install" onClick={install}>
                      <Trans>Installa</Trans>
                    </Button>
                  )}
                  {/* un solo bottone PRIMARIO per avviso: l'azione del motore. Accanto a lei
                      «Riprova» passa in secondo piano; da solo (Docker, macOS non supportato,
                      preparazione in errore) resta quello di oggi */}
                  <Button
                    size="sm"
                    variant={notice.kind === 'engine' && notice.action !== null ? 'secondary' : 'primary'}
                    disabled={busy || reading}
                    data-testid="computer-engine-retry"
                    onClick={readEngineStatus}
                  >
                    <Trans>Riprova</Trans>
                  </Button>
                </span>
              )}
            >
              {notice.kind === 'docker'
                ? (
                  <>
                    {i18n._(notice.text)}{' '}
                    <a className="underline" href={notice.url} target="_blank" rel="noreferrer">
                      {i18n._(notice.linkLabel)}
                    </a>
                  </>
                )
                : i18n._(notice.text)}
            </Notice>
            {/* l'azione non è riuscita (per esempio «Accendi»): il motivo sotto
                l'avviso, come la riga delle Impostazioni — mai un clic senza esito */}
            {actionError && (
              <Notice tone="destructive" testId="computer-engine-error" icon={<TriangleAlert className="size-4" aria-hidden="true" />}>
                {actionError.slice(0, 320)}
              </Notice>
            )}
          </PageColumn>
        </div>
      )}

      {/* M10 (fase 0.3.1001): prefisso dei nomi del box di prova non valido —
          la riga lo dice; la sandbox non parte mai coi nomi dell'utente */}
      {boxMode && prefixInvalid && (
        <div className="shrink-0 border-b border-border/50 py-1">
          <PageColumn inset="panel">
            <Notice tone="destructive" icon={<TriangleAlert className="size-4" aria-hidden="true" />}>
              <Trans>Prefisso di prova non valido: correggi SANDBOT_TEST_BOX_PREFIX (deve partire per «sbtest») o toglierla, poi riavvia.</Trans>
            </Notice>
          </PageColumn>
        </div>
      )}

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* ogni scheda visitata resta MONTATA: la sessione (terminale, anteprima)
            sopravvive al passaggio dall'una all'altra */}
        <div className={`h-full overflow-y-auto scroll-thin ${tab === 'screen' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'screen'}>
          {visited.has('screen') && <BotScreen agentId={agentId} inPanel />}
        </div>
        <div className={`h-full ${tab === 'terminal' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'terminal'}>
          {visited.has('terminal') && <ComputerTerminal agentId={agentId} />}
        </div>
        <div className={`h-full overflow-y-auto scroll-thin ${tab === 'files' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'files'}>
          {visited.has('files') && <ComputerFiles agentId={agentId} active={tab === 'files'} />}
        </div>
        <div className={`h-full overflow-y-auto scroll-thin ${tab === 'activity' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'activity'}>
          {visited.has('activity') && (
            <ComputerActivity
              agentId={agentId}
              active={tab === 'activity'}
              filter={activityFilter}
              onErrorCountChange={setActivityErrors}
            />
          )}
        </div>
      </div>
    </section>
  )
}
