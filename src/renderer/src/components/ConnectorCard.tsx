import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Trans } from '@lingui/react/macro'
import { Check } from 'lucide-react'
import { api, useStore } from '../store'
import type { TranscriptEntry } from '../../../shared/types'
import { logoUrlForSlug } from '../lib/app-logos'
import { composioRouteFor } from '../lib/connector-route'
// B3 (fase b20-bug): l'esito che il daemon pubblica per i flussi in background (stessa regola della riga)
import { appConnectPublishedFailure } from '../lib/app-connect-flow'
// La card è LOGICA — i dati e i clic — sopra ChatCard, il guscio del catalogo, nella sua forma su una riga
import { ChatCard } from './ui/chat-card'
import { Icon } from './ui/icon'
import { Row } from './ui/row'
import { Notice } from './ui/notice'
import { Text } from './ui/text'
import { Button } from './ui/button'

export function ConnectorCard({ entry }: { entry: TranscriptEntry }) {
  const message = (entry.meta?.message ?? {}) as { connectorId?: string; name?: string; reason?: string }
  const [status, setStatus] = useState<'pending' | 'connecting' | 'connected' | 'failed'>(
    entry.meta?.connected ? 'connected' : 'pending'
  )
  const connectors = useStore((s) => s.connectors)
  // fase app (A4 punto 6): la card può proporre anche un'app Composio — il
  // bottone chiama l'attivazione Composio, il click resta dell'utente
  const composio = useStore((s) => s.composio)
  const isComposio = (message.connectorId ?? '').startsWith('composio:')
  const composioSlug = isComposio ? (message.connectorId ?? '').slice('composio:'.length) : null
  // fase Composio OAuth (C5): la card di collegamento del gateway
  const isGatewayApp = (message.connectorId ?? '').startsWith('composio-app:')
  const gatewaySlug = isGatewayApp ? (message.connectorId ?? '').slice('composio-app:'.length) : null
  const gatewayKey = entry.meta?.gatewayKey as string | undefined
  const composioGateway = useStore((s) => s.composioGateway)
  const refreshComposioGateway = useStore((s) => s.refreshComposioGateway)
  // A local cancellation reopens the offer. A timeout offers a retry.
  const cancelledHere = useRef(false)
  // B3 (fase b20-bug): sulla strada di apps:connect il motivo quando non è
  // partito (dalla risposta, o dall'esito che il daemon pubblica per i flussi
  // in background) — la card non resta «In attesa del login…» per sempre
  const [routeError, setRouteError] = useState('')
  const routeClickedAt = useRef(0)

  // Verifica impostazioni: una curata diretta che non può aprire il login
  // (Gmail di Google senza client OAuth) segue la strada della finestra App —
  // apps:connect, cioè il login di Composio e poi l'app. Null = strada diretta.
  const route = useMemo(
    () => (isComposio || isGatewayApp ? null : composioRouteFor(message.connectorId, connectors)),
    [isComposio, isGatewayApp, message.connectorId, connectors]
  )

  // lo stato reale del connettore (la connessione può avvenire anche dalle Impostazioni)
  useEffect(() => {
    const live = connectors.find((c) => c.id === message.connectorId)
    if (live?.state.status === 'connected') setStatus('connected')
    // verifica impostazioni: il flusso può fermarsi PRIMA del browser (per
    // esempio un connettore Google senza client OAuth): lo stato vero passa a
    // 'error' e la card non deve restare «In attesa del login…» per sempre.
    // L'effetto rigira solo quando arriva un evento {type:'connectors'}, quindi
    // un errore vecchio non chiude subito un nuovo tentativo
    // (solo sulla strada diretta: su quella di Composio l'errore vecchio del
    // connettore diretto non dice niente del tentativo in corso)
    if (!route && live?.state.status === 'error') setStatus((s) => (s === 'connecting' ? 'failed' : s))
    // fase app: lo stato reale di un'app Composio (collegata anche dalla finestra App)
    if (composioSlug && composio?.connected.some((a) => a.slug === composioSlug && a.status === 'ACTIVE')) setStatus('connected')
  }, [connectors, message.connectorId, composio, composioSlug, route])

  // C5: lo stato reale di un'app del gateway — collegata, in attesa o fallita;
  // mentre l'attesa è viva si rilegge ogni 2 s (il daemon emette {type:'connectors'}).
  // V6 (prova vera): quando il gateway NON ha più un'attesa per questo slug la
  // card non resta MAI «in attesa»: o è collegata, o è fallita (Riprova), o è
  // tornata a «Collega» dopo l'annullo di qui
  useEffect(() => {
    if (!gatewaySlug) return
    const app = composioGateway?.connected.find((a) => a.slug === gatewaySlug)
    if (app?.status === 'ACTIVE') {
      setStatus('connected')
      return
    }
    const pending = composioGateway?.pending
    if (pending?.slug === gatewaySlug) {
      setStatus((s) => (s === 'connected' ? s : pending.failed ? 'failed' : 'connecting'))
      return
    }
    setStatus((s) => {
      if (s === 'connected') return s
      if (cancelledHere.current) return 'pending'
      return s === 'connecting' || s === 'failed' ? 'failed' : s
    })
  }, [composioGateway, gatewaySlug])
  useEffect(() => {
    if (!gatewaySlug || status !== 'connecting') return
    const timer = setInterval(() => { void refreshComposioGateway() }, 2000)
    return () => clearInterval(timer)
  }, [gatewaySlug, status, refreshComposioGateway])

  const refreshConnectors = useStore((s) => s.refreshConnectors)
  useEffect(() => {
    if (!route) return
    if (composioGateway?.connected.some((a) => a.slug === route.composioSlug && a.status === 'ACTIVE')) {
      setStatus('connected')
      return
    }
    const pending = composioGateway?.pending
    if (pending?.slug === route.composioSlug && pending.failed) setStatus((s) => (s === 'connecting' ? 'failed' : s))
    // B3: finito male in background (per esempio il login di Composio) — solo l'esito di QUESTO clic
    const failed = appConnectPublishedFailure(route.appId, routeClickedAt.current, composioGateway?.appConnect)
    if (failed) {
      setRouteError(failed.error)
      setStatus((s) => (s === 'connecting' ? 'failed' : s))
    }
  }, [route, composioGateway])
  useEffect(() => {
    if (!route || status !== 'connecting') return
    // come la finestra App: durante il login e l'attesa dell'app si rilegge
    const timer = setInterval(() => {
      void refreshConnectors()
      void refreshComposioGateway()
    }, 2000)
    return () => clearInterval(timer)
  }, [route, status, refreshConnectors, refreshComposioGateway])

  if (!message.connectorId) return null
  const needsAuth = Boolean(entry.meta?.needsAuth)
  const liveError = route ? undefined : connectors.find((c) => c.id === message.connectorId)?.state.error
  // fase catalogo app (P7): il logo VERO del catalogo quando c'è (per le app
  // Composio; le curate dirette hanno il segno lucide di un collegamento —
  // prima l'emoji del connettore: nell'interfaccia non ce ne sono, DS4)
  const catalogLogo = composioSlug ?? gatewaySlug ? logoUrlForSlug((composioSlug ?? gatewaySlug)!) : null

  const connect = async (): Promise<void> => {
    setStatus('connecting')
    cancelledHere.current = false
    try {
      // fase app: l'app Composio si collega col flusso Composio (chiave già
      // attiva o foglio di attivazione dalla finestra App)
      if (composioSlug) {
        const r = await api.composioConnect(composioSlug)
        if (!r.started && r.error) setStatus('failed')
        return
      }
      // fase Composio OAuth (C5): il clic apre il link registrato dal daemon
      // e l'attesa del login aggiorna la card (polling qui sopra)
      if (gatewaySlug) {
        if (!gatewayKey) {
          setStatus('failed')
          return
        }
        const r = await api.composioGatewayCardConnect(gatewayKey)
        if (!r.ok) setStatus('failed')
        return
      }
      // la strada della finestra App (login di Composio, poi l'app): il
      // collegamento lo decide apps:connect, come il «Connetti» delle App
      if (route) {
        routeClickedAt.current = Date.now()
        setRouteError('')
        const r = await api.appsConnect(route.appId)
        // B3: non partito → il motivo (prima solo «Non riuscito», o peggio l'attesa senza fine)
        if (!r.started) {
          setRouteError(r.error ?? '')
          setStatus('failed')
        }
        void refreshConnectors().catch(() => undefined)
        void refreshComposioGateway().catch(() => undefined)
        return
      }
      await api.connectorsConnect(message.connectorId!)
      // il flusso OAuth col browser dura qualche minuto: gli eventi
      // {type:'connectors'} aggiorneranno lo stato qui e nella vista Impostazioni
    } catch (e) {
      console.error('connectorsConnect:', e instanceof Error ? e.message : e)
      setStatus('failed')
    }
  }

  // V6 (prova vera): Annulla durante l'attesa — l'attesa del login si ferma e
  // la card torna a «Collega»
  const cancelGateway = async (): Promise<void> => {
    cancelledHere.current = true
    try { await api.composioGatewayCancel() } catch { /* The gateway may have stopped. */ }
    await refreshComposioGateway().catch(() => undefined)
    setStatus('pending')
  }

  const cancelRoute = async (): Promise<void> => {
    if (!route) return
    try { await api.appsCancelConnect(route.appId) } catch { /* The connection may have closed. */ }
    void refreshConnectors()
    void refreshComposioGateway()
    setStatus('pending')
  }

  // V6 (prova vera): Riprova dopo un fallimento — chiede un link NUOVO
  // (quello vecchio è monouso) con una nuova chiamata `add` e una nuova attesa
  const retryGateway = async (): Promise<void> => {
    if (!gatewaySlug) return
    cancelledHere.current = false
    setStatus('connecting')
    try {
      const r = await api.composioGatewayConnect(gatewaySlug, message.name ?? undefined)
      if (!r.ok && !r.already) setStatus('failed')
      await refreshComposioGateway().catch(() => undefined)
    } catch {
      setStatus('failed')
    }
  }

  const name = message.name || message.connectorId
  const viaComposio = isComposio || isGatewayApp || !!route
  const login = <Trans>In attesa del login nel browser…</Trans>
  const expired = needsAuth && status === 'pending'
  const details = (
    <>
      {message.reason}
      {viaComposio && <Text size="small" tone="muted"><Trans>Tramite Composio: login e azioni passano dai suoi server</Trans></Text>}
    </>
  )

  if (expired) {
    return (
      <Notice
        fill
        tone="destructive"
        testId="connector-card"
        description={message.reason || viaComposio ? details : undefined}
        action={<Button variant="secondary" onClick={() => void connect()}><Trans>Riconnetti</Trans></Button>}
      >
        <Trans>Il collegamento a {name} è scaduto.</Trans>
      </Notice>
    )
  }

  // One line, as in the mockup: the app on the left, what to do or how it ended on the right.
  let azioni: ReactNode
  if (status === 'connected') {
    azioni = <Text as="span" tone="primary"><Row gap="tight"><Icon icon={Check} /><Trans>Collegata</Trans></Row></Text>
  } else if (status === 'connecting' && (route || isGatewayApp)) {
    azioni = (
      <Button variant="secondary" onClick={() => void (route ? cancelRoute() : cancelGateway())}>
        <Trans>Annulla</Trans>
      </Button>
    )
  } else if (status !== 'failed') {
    azioni = (
      <Button disabled={status === 'connecting'} onClick={() => void connect()}>
        {status === 'connecting' ? login : <Trans>Connetti</Trans>}
      </Button>
    )
  }

  return (
    <ChatCard
      inLinea
      testId="connector-card"
      logo={catalogLogo}
      nome={name}
      titolo={name}
      sottotitolo={message.reason || viaComposio ? (
        <>
          {message.reason && <Text as="span" size="small" tone="muted" shrink={false} className="block">{message.reason}</Text>}
          {viaComposio && <Text as="span" size="small" tone="muted" shrink={false} className="block"><Trans>Tramite Composio: login e azioni passano dai suoi server</Trans></Text>}
          {status === 'connecting' && (route || isGatewayApp) && <Text as="span" size="small" tone="muted" shrink={false} className="block">{login} <Trans>La scheda si aggiorna da sola.</Trans></Text>}
        </>
      ) : undefined}
      azioni={azioni}
    >
      {status === 'failed' && (
        <Notice
          fill
          tone="destructive"
          action={isGatewayApp && <Button variant="secondary" onClick={() => void retryGateway()}><Trans>Riprova</Trans></Button>}
          description={!isGatewayApp && (
            <>
              <Trans>Chiedi al bot di riprovare il collegamento.</Trans>
              {liveError && <Text size="small">{liveError}</Text>}
              {routeError && <Text size="small" testId="connector-card-error">{routeError}</Text>}
            </>
          )}
        >
          <Trans>Non riuscito</Trans>
        </Notice>
      )}
    </ChatCard>
  )
}
