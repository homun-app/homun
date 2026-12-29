// The requests of one team, opened from «Rivedi tutte» and from an agent that waits. A request is the card of
// «Da approvare», with the same words and the same choices: here only those of this team. Below, what the team
// did by itself and what the reviewer let through.
import { Trans, Plural, useLingui } from '@lingui/react/macro'
import { toolDisplayName } from '../../../shared/tool-names'
import type { ApprovalsCenterRow, SquadPendingApprovalInfo } from '../../../shared/types'
import { api, useStore } from '../store'
import { CenterCard } from './CenterCard'
import { Button } from './ui/button'
import { ListGroup } from './ui/list-group'
import { ListRow } from './ui/list-row'
import { PageHeader } from './ui/page-header'
import { PageShell, type PageWidth } from './ui/page-shell'
import { Stack } from './ui/stack'
import { Text } from './ui/text'

/**
 * K3, difetto (d): il conteggio di «Fatto da soli, senza chiederti» col
 * PLURALE di Lingui — prima «{count} {etichetta}» diceva «1 comandi nel
 * computer». Le stringhe sono fisse, una voce per attività (il plurale si
 * decide nel catalogo, non si costruisce).
 */
function Conteggio({ id, count }: { id: 'files' | 'commands' | 'pages' | 'bot-messages'; count: number }) {
  switch (id) {
    case 'files': return <Plural value={count} one="# file scritto nel computer" other="# file scritti nel computer" />
    case 'commands': return <Plural value={count} one="# comando nel computer, senza rete" other="# comandi nel computer, senza rete" />
    case 'pages': return <Plural value={count} one="# pagina web letta" other="# pagine web lette" />
    case 'bot-messages': return <Plural value={count} one="# messaggio tra bot della squadra" other="# messaggi tra bot della squadra" />
  }
}

/** Before the details of a request arrive: what the team already knows of it, to be decided one time only. */
function plainRow(r: SquadPendingApprovalInfo, squad: { id: number; name: string }): ApprovalsCenterRow {
  const input = r.memberModel ? { target: 'member_model' } : r.delegatedRoutine ? { action: 'delegate' } : r.command === undefined ? {} : { command: r.command }
  return { ...r, parentId: null, parentName: null, botId: r.agentId, botName: r.agentName, squad, entryId: 0, isDraft: false, preview: null, meta: { input, squadAlwaysAsk: true } }
}

/** As wide as «To approve». */
const CENTER_WIDTH: PageWidth = 'page'

export function ApprovalsQueue() {
  const { i18n, t } = useLingui()
  const groups = useStore((s) => s.groups)
  const openGroupId = useStore((s) => s.openGroupId)
  const groupPending = useStore((s) => s.groupPending)
  const approvalsAll = useStore((s) => s.approvalsAll)
  const groupActivity = useStore((s) => s.groupActivity)
  const groupReviewerPassed = useStore((s) => s.groupReviewerPassed)
  const setApprovalsQueueOpen = useStore((s) => s.setApprovalsQueueOpen)
  const refreshSquadData = useStore((s) => s.refreshSquadData)
  const group = groups.find((g) => g.id === openGroupId)
  if (openGroupId === null || !group) return null
  const now = Date.now()
  return (
    <section aria-label={t`Da approvare`}>
      <PageShell
        width={CENTER_WIDTH}
        z={20}
        testId="approvals-queue"
        header={
          <PageHeader
            title={t`Da approvare, ${group.name}`}
            back={{ onClick: () => setApprovalsQueueOpen(false), label: t`Torna alla squadra`, testId: 'approvals-back' }}
          />
        }
        contentClassName="flex flex-col gap-section"
      >
        <Stack gap="none" className="gap-btn-inset">
          {groupPending.length === 0 && <Text tone="muted"><Trans>Nessuna richiesta in attesa.</Trans></Text>}
          {groupPending.map((r) => (
            <div key={`${r.agentId}:${r.approvalId}`} data-testid="approval-row">
              <CenterCard team now={now} r={approvalsAll.find((x) => x.approvalId === r.approvalId) ?? plainRow(r, group)} />
            </div>
          ))}
          <Text size="small" tone="muted"><Trans>Nessuna richiesta di dati tuoi, pagamenti o invii passa senza di te.</Trans></Text>
        </Stack>

        <ListGroup titolo={<Trans>Fatto da soli, senza chiederti</Trans>}>
          {groupActivity.map((a) => (
            // il conteggio è il titolo; chi l'ha fatto è la riga grigia (i nomi possono essere molti: si tronca)
            <ListRow
              key={a.id}
              titolo={<Conteggio id={a.id} count={a.count} />}
              sottotitolo={a.who.length > 0 ? a.who.join(', ') : '—'}
            />
          ))}
        </ListGroup>

        {groupReviewerPassed.length > 0 && (
          <ListGroup titolo={<Trans>Lasciato passare dal revisore</Trans>}>
            {groupReviewerPassed.map((r, i) => (
              <ListRow
                key={i}
                titolo={<Trans>{r.agentName} · {r.reason ?? toolDisplayName(r.tool, i18n.locale === 'en' ? 'en' : 'it')}</Trans>}
                azione={r.grantId !== null ? (
                  <Button variant="secondary" size="sm" onClick={() => { void api.grantRevoke(r.grantId!).then(() => refreshSquadData({ forceBadges: true })) }}>
                    <Trans>Annulla la concessione</Trans>
                  </Button>
                ) : undefined}
              />
            ))}
          </ListGroup>
        )}
      </PageShell>
    </section>
  )
}
