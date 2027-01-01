// «Computer dei bot» in «Dati e computer»: the state of the engine with its one action, where the
// commands run, which engine, and how to remove the tool of Apple. «Installa» starts the same
// preparation as the guide, and its progress shows here. Commands run on the Mac only if the person
// chooses it; choosing the computer of the bot starts the preparation when it is missing.
import { useEffect, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { api, useStore } from '../../store'
import type { EngineStatusInfo } from '../../../../shared/types'
import { BoxSetupProgress } from '../BoxSetupProgress'
import { boxSetupActive } from '../../lib/box-setup-rows'
import { engineRowAction, engineStateKind, engineStatusText } from '../../lib/engine-status'
import { Button } from '../ui/button'
import { SettingsGroup } from './SettingsGroup'
import { FIELD_ROW_CLS, SettingsNote, SettingsRow } from './SettingsRow'
import { Select } from '../ui/select'
import { Text } from '../ui/text'

export const APPLE_CONTAINER_RELEASES_URL = 'https://github.com/apple/container/releases'

/** L'etichetta del selettore (pura). */
export function engineChoiceLabel(id: EngineStatusInfo['setting']): MessageDescriptor {
  switch (id) {
    case 'auto': return msg`Automatico`
    case 'apple-container': return msg`Apple container`
    case 'docker': return msg`Docker`
    case 'wslc': return msg`WSL di Windows`
  }
}

// ---- MB3 (fase modalita-box): la SCELTA dell'utente — dove girano i comandi ----

/** Il valore letto del setting, PULITO come sandboxMode (lo storico 'docker' È il box). */
export function sandboxModeCoerced(v: string): 'box' | 'host' {
  return v === 'box' || v === 'docker' ? 'box' : 'host'
}

/** Le due voci della scelta (pura). */
export function modeChoiceLabel(id: 'box' | 'host', windows = false): MessageDescriptor {
  switch (id) {
    case 'box': return msg`Sul computer del bot`
    case 'host': return windows ? msg`Direttamente sul PC` : msg`Direttamente sul Mac`
  }
}

/** Commands do not run on a Windows PC itself: there that choice is offered only while it is the one in force. */
export function modeChoices(mode: 'box' | 'host' | null, windows: boolean): Array<'box' | 'host'> {
  return windows && mode !== 'host' ? ['box'] : ['box', 'host']
}

/** Il consiglio sotto la scelta (pura): cosa significa la voce selezionata. */
export function modeChoiceHint(mode: 'box' | 'host', windows = false): MessageDescriptor {
  if (windows) return mode === 'box' ? msg`Consigliato: nel computer del bot, non sul PC.` : msg`Su Windows i comandi funzionano solo nel computer del bot.`
  return mode === 'box'
    ? msg`Consigliato: nel computer del bot, non sul Mac.`
    : msg`I comandi girano direttamente sul Mac, con le approvazioni; niente browser del bot.`
}

export function EngineSection({ initial }: { initial?: EngineStatusInfo | null }) {
  const { i18n } = useLingui()
  const [st, setSt] = useState<EngineStatusInfo | null>(initial ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // OB3: lo stato della preparazione (RPC + evento box-setup, senza ricaricare)
  const boxSetup = useStore((s) => s.boxSetup)
  const boxSetupStart = useStore((s) => s.boxSetupStart)
  const boxSetupCancel = useStore((s) => s.boxSetupCancel)
  const boxSetupRetry = useStore((s) => s.boxSetupRetry)
  const boxSetupOpenInstaller = useStore((s) => s.boxSetupOpenInstaller)
  // MB3 (fase modalita-box): la scelta — dove girano i comandi del bot
  const sandboxModeSet = useStore((s) => s.sandboxModeSet)
  const [mode, setMode] = useState<'box' | 'host' | null>(null)

  // MB3: la modalità si LEGGE dal setting (lo storico 'docker' vale box);
  // non c'è un default acceso finché la lettura non arriva
  useEffect(() => {
    void api.settingsGet<string>('sandbox.mode', 'host')
      .then((v) => setMode(sandboxModeCoerced(String(v))))
      .catch(() => undefined)
  }, [])
  // OB5: «Disinstalla lo strumento di Apple» (visibile solo se installato)
  const [uninstalling, setUninstalling] = useState(false)
  const containerInstalled = st !== null && st.appleState !== 'not-installed' && st.appleState !== 'unsupported'

  const load = (): void => {
    void api.boxEngineStatus().then(setSt).catch(() => undefined)
  }
  useEffect(load, [])

  const choose = (engine: EngineStatusInfo['setting']): void => {
    setBusy(true)
    setError(null)
    void api
      .boxEngineSet(engine)
      .then(setSt)
      .catch(() => undefined)
      .finally(() => setBusy(false))
  }

  // MB3: la scelta DELL'UTENTE — la si vede subito e passa dall'azione di
  // store sandboxModeSet (UNA RPC per mode + modeSet, la card rilegge la
  // modalità, e «Sul computer del bot» senza preparazione la avvia)
  const chooseMode = (m: 'box' | 'host'): void => {
    setMode(m)
    void sandboxModeSet(m)
  }

  const runEngine = (what: 'start' | 'kernel'): void => {
    setBusy(true)
    setError(null)
    // il kernel si installa SOLO dopo il SÌ esplicito (la riga lo chiede)
    if (what === 'kernel' && !window.confirm(i18n._(msg`Installare il sistema Linux consigliato da Apple? Verrà scaricato (circa 1 GB).`))) {
      setBusy(false)
      return
    }
    const done = (r: { ok: boolean; error?: string }): void => {
      if (!r.ok) setError(r.error ?? 'error')
      setBusy(false)
      load()
    }
    const p = what === 'start' ? api.boxEngineStart() : api.boxEngineKernelInstall()
    void p.then(done).catch(() => {
      setBusy(false)
      load()
    })
  }

  const runUninstall = (): void => {
    // il dialogo di conferma, IN PAROLE (la spec lo fissa)
    if (!window.confirm(i18n._(msg`Toglie container da /usr/local. Ti chiederà la password del Mac. I computer dei bot vengono rimossi.`))) return
    setUninstalling(true)
    setError(null)
    void api.boxEngineUninstall()
      .then((r) => { if (!r.ok) setError(r.error ?? 'error') })
      .catch(() => setError('error'))
      .finally(() => { setUninstalling(false); load() })
  }

  const status = st ? engineStatusText(st) : null
  const kind = st ? engineStateKind(st) : null
  const windows = st?.wslcState !== undefined
  const ready = kind === 'ready-docker' || kind === 'ready-apple' || kind === 'ready-wslc'
  const engine = kind === 'ready-docker' ? 'Docker' : kind === 'ready-wslc' ? 'WSL' : 'Apple container'
  const stateLine = !status ? i18n._(msg`Sto guardando…`)
    : !ready ? i18n._(status.text)
      : st?.setting === 'auto' ? i18n._(msg`Motore scelto in automatico: ${engine}`) : engine
  // OBR4: l'azione che la riga mostra passa da qui — con la preparazione in
  // errore «Installa» sparisce (resta solo «Riprova», nel riquadro dell'errore)
  const rowAction = engineRowAction(status?.action ?? null, boxSetup?.phase ?? null)
  // OB3: la lista d'avanzamento si mostra quando la preparazione CORRE (o è
  // ferma su un errore da riprovare) — a ready basta la riga del motore
  const showProgress = boxSetup !== null && (boxSetupActive(boxSetup.phase) || boxSetup.phase === 'error')
  return (
    // il testid sta su un involucro: la sezione è il gruppo (l'etichetta e la scheda), e la sonda di
    // box-container legge lo stato, i bottoni e i testid dei SUOI discendenti
    <div data-testid="engine-section">
      <SettingsGroup label={i18n._(msg`Computer dei bot`)}>
        <SettingsRow
          testId="engine-status-text"
          title={i18n._(msg`Stato`)}
          description={stateLine}
          control={<>
            {ready && <Text as="span" tone="ok" shrink={false}>{i18n._(msg`Acceso`)}</Text>}
            {rowAction === 'start' && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => runEngine('start')}>
                {i18n._(msg`Accendi`)}
              </Button>
            )}
            {rowAction === 'kernel' && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => runEngine('kernel')}>
                {i18n._(msg`Installa il sistema`)}
              </Button>
            )}
            {rowAction === 'install' && (
              <Button variant="secondary" size="sm" disabled={busy} data-testid="engine-install" onClick={() => { void boxSetupStart() }}>
                {i18n._(msg`Installa`)}
              </Button>
            )}
          </>}
        />
        {st?.appleState === 'not-installed' && (
          // the link stays outside the message
          <SettingsNote testId="engine-install-hint">
            {i18n._(msg`Il computer dei bot senza Docker usa Apple container: lo installa Apple col suo pacchetto firmato (chiede la password del Mac).`)}{' '}
            <a className="underline" href={APPLE_CONTAINER_RELEASES_URL} target="_blank" rel="noreferrer">
              {i18n._(msg`Dettagli`)}
            </a>
          </SettingsNote>
        )}
        {st?.wslcState === 'not-installed' && (
          <SettingsNote testId="engine-install-hint">
            {i18n._(msg`Il computer dei bot usa WSL, il sistema di Microsoft per usare Linux su Windows. Windows chiede il permesso e può servire un riavvio.`)}
          </SettingsNote>
        )}
        {/* OB3: la lista d'avanzamento della preparazione, la STESSA della guida */}
        {showProgress && boxSetup && (
          <div className="py-3">
            <BoxSetupProgress
              state={boxSetup}
              onOpenInstaller={() => { void boxSetupOpenInstaller() }}
              onCancel={() => { void boxSetupCancel() }}
            />
            {boxSetup.phase === 'error' && boxSetup.error && (
              <div className="mt-2 flex items-center justify-between gap-3">
                <Text size="small" tone="destructive" className="m-0" data-testid="engine-setup-error">{boxSetup.error.message}</Text>
                <Button variant="secondary" size="sm" data-testid="engine-setup-retry" onClick={() => { void boxSetupRetry() }}>
                  {i18n._(msg`Riprova`)}
                </Button>
              </div>
            )}
          </div>
        )}
        <SettingsRow
          title={i18n._(msg`Dove girano i comandi`)}
          description={mode !== null ? <span data-testid="sandbox-mode-hint">{i18n._(modeChoiceHint(mode, windows))}</span> : undefined}
          control={
            <Select className={FIELD_ROW_CLS} aria-label={i18n._(msg`Dove girano i comandi`)} data-testid="sandbox-mode-choice" disabled={busy || mode === null}
              value={mode ?? ''} onChange={(e) => chooseMode(e.target.value as 'box' | 'host')}>
              {mode === null && <option value="" />}
              {modeChoices(mode, windows).map((id) => <option key={id} value={id} data-testid={`sandbox-mode-${id}`}>{i18n._(modeChoiceLabel(id, windows))}</option>)}
            </Select>
          }
        />
        <SettingsRow
          title={i18n._(msg`Motore`)}
          control={
            <Select className={FIELD_ROW_CLS} aria-label={i18n._(msg`Motore`)} data-testid="engine-choice" disabled={busy}
              value={st?.setting ?? 'auto'} onChange={(e) => choose(e.target.value as EngineStatusInfo['setting'])}>
              {(['auto', windows ? 'wslc' : 'apple-container', 'docker'] as const).map((id) => <option key={id} value={id}>{i18n._(engineChoiceLabel(id))}</option>)}
            </Select>
          }
        />
        {containerInstalled && (
          <SettingsRow
            title={i18n._(msg`Strumento di Apple`)}
            description={<span data-testid="engine-uninstall-hint">{i18n._(msg`Toglierlo chiede la password del Mac e rimuove i computer dei bot.`)}</span>}
            control={
              // window.confirm asks before anything is removed
              <Button variant="destructive" size="sm" disabled={uninstalling} data-testid="engine-uninstall" aria-label={i18n._(msg`Disinstalla lo strumento di Apple`)} onClick={() => runUninstall()}>
                {i18n._(msg`Disinstalla`)}
              </Button>
            }
          />
        )}
        {error && (
          <SettingsNote tone="destructive" testId="engine-error">
            {/* OBR2: il messaggio dell'uninstall manuale porta il comando di Apple
                da COPIARE (~210 caratteri): il tetto non lo deve tagliare */}
            {error.slice(0, 320)}
          </SettingsNote>
        )}
      </SettingsGroup>
    </div>
  )
}
