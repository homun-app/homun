// The right column: of the open team (TeamColumn) or of the open bot (BotColumn), beside the chat or
// as a sheet over it when the window is narrow. The choice of the model of a bot is here too, once,
// for the row under the text and for its page in Settings.
import { pageOpen } from '../lib/page-open'
import { useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { Agent } from '../../../shared/types'
import type { LayoutResult } from '../layout'
import { api, useStore, useResolvedModel } from '../store'
import { BotColumn } from './BotColumn'
import { TeamColumn } from './TeamColumn'
import { ModelSelect, type ModelSelectProps } from './ui/ModelSelect'
import { Text } from './ui/text'

/**
 * RV4 (fase beta.2): il selettore del modello del bot — UN solo posto (il
 * ModelSelect di fase impostazioni I6, con la patch di providerId/model e
 * thinking): lo usa «Avanzate» del foglio «Impostazioni del bot» e, da G7.1,
 * la pillola della testata del pannello destro (la variante `trigger`: lo
 * stesso popover ancorato alla pillola). Nessun secondo selettore, nessuna
 * logica di patch duplicata, nessun elenco di modelli scritto qui.
 */
export function BotModelSelect({ agentId, defaultOpen, trigger, open, onOpenChange, className, popoverClassName, foot, separateThinking }: {
  /** the reasoning has a row of its own beside this one */
  separateThinking?: boolean
  className?: string
  foot?: ModelSelectProps['foot']
  agentId: string
  defaultOpen?: boolean
  trigger?: ModelSelectProps['trigger']
  open?: boolean
  onOpenChange?: (open: boolean) => void
  popoverClassName?: string
}) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const agent = agents.find((a) => a.id === agentId)
  // fase 16c correzioni (R4): il modello risolto dal selettore UNICO;
  // followsMain vale anche per il provider proprio sparito (R3.6)
  const resolved = useResolvedModel(agentId)
  const [failed, setFailed] = useState(false)
  if (!agent) return null
  const followsMain = resolved?.followsMain === true
  const patch = (p: Partial<Agent>): void => {
    setFailed(false)
    void api.updateAgent(agent.id, p).catch(() => setFailed(true))
  }
  return <>
    <ModelSelect
      value={followsMain || !agent.providerId || !agent.model
        ? null
        : { providerId: agent.providerId, model: agent.model }}
      onChange={(r) => patch(r ? { providerId: r.providerId, model: r.model } : { providerId: null, model: null })}
      allowFollowMain
      thinking={agent.thinking ?? 'default'}
      onThinking={separateThinking ? undefined : (level) => patch({ thinking: level })}
      // «Come gli altri»: i livelli del ragionamento vengono dal modello
      // principale risolto (il ⋯ resta offerto anche seguendo)
      followModel={followsMain && resolved ? { providerId: resolved.providerId, model: resolved.model } : null}
      aria-label={t`Modello del bot`}
      defaultOpen={defaultOpen}
      trigger={trigger}
      open={open}
      onOpenChange={onOpenChange}
      className={className}
      popoverClassName={popoverClassName}
      foot={foot}
    />
    {failed && <Text size="caption" role="alert" tone="destructive"><Trans>Salvataggio non riuscito. Riprova.</Trans></Text>}
  </>
}

/** CD1: nome corto del modello senza prefisso provider né suffissi :cloud/:latest. */
export function shortModelName(model: string): string {
  const withoutProvider = model.includes('/') ? model.slice(model.lastIndexOf('/') + 1) : model
  return withoutProvider.replace(/:(cloud|latest)$/i, '')
}

export function RightPanel({ layout }: { layout: LayoutResult }) {
  const rightPanel = useStore((s) => s.rightPanel)
  const setRightPanel = useStore((s) => s.setRightPanel)
  const setPanelTab = useStore((s) => s.setPanelTab)
  const openGroupId = useStore((s) => s.openGroupId)
  const groups = useStore((s) => s.groups)
  // fase 16b correzioni 2 (Q1): chiudere torna alla prima scheda, così
  // layoutFor non resta sul wide del Computer
  // G2 (fase 0.3.1001 grafica): il focus torna al bottone PanelRight della
  // fascia alta, che con la chiusura ricompare (✕, Esc e velo passano qui)
  const close = (): void => {
    setPanelTab('activity')
    useStore.setState({ panelWide: false, panelJob: null })
    setRightPanel(false)
    useStore.getState().requestPanelFocusRestore()
  }
  // il pannello in overlay si chiude anche con Esc (con la ✕ e col clic fuori
  // ci sono già); se un altro gestore ha già consumato l'Esc (menu,
  // autocompletamento @, pagina aperta) qui non si fa niente
  useEffect(() => {
    if (layout.panel !== 'overlay') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented && !pageOpen(useStore.getState())) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.panel, setRightPanel, setPanelTab])
  if (!rightPanel) return null
  const group = groups.find((g) => g.id === openGroupId)
  const body = group ? (
    <TeamColumn key={group.id} layout={layout} group={group} onClose={close} />
  ) : (
    <BotColumn layout={layout} onClose={close} />
  )
  // M6 (fase 0.3.1001): l'overlay è un VERO foglio sovrapposto — velo visibile
  // sulla chat (niente testo leggibile coperto a metà), Esc e clic sul velo
  // chiudono, il focus resta dentro il pannello, aria-modal
  if (layout.panel === 'overlay') {
    return <OverlaySheet onClose={close}>{body}</OverlaySheet>
  }
  return body
}

/**
 * M6: il foglio sovrapposto del pannello. Velo che oscura la chat sottostante,
 * dialogo aria-modal, focus intrappolato dentro (Tab si ricicla) e primo
 * controllo messo a fuoco all'apertura.
 */
function OverlaySheet({ onClose, children }: { onClose(): void; children: React.ReactNode }) {
  const { i18n } = useLingui()
  const rootRef = useRef<HTMLDivElement>(null)
  // all'apertura il focus ENTRA nel foglio (il bottone ✕ del pannello)
  useEffect(() => {
    const first = rootRef.current?.querySelector<HTMLElement>('button')
    first?.focus()
  }, [])
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || !rootRef.current) return
    const focusables = Array.from(
      rootRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null)
    if (focusables.length === 0) return
    const first = focusables[0]!
    const last = focusables[focusables.length - 1]!
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={i18n.t(msg`Pannello del bot`)}
      className="absolute inset-0 z-40"
      onKeyDown={onKeyDown}
    >
      <div className="absolute inset-0 bg-foreground/25 backdrop-blur-[2px]" aria-hidden="true" onClick={onClose} />
      {children}
    </div>
  )
}
