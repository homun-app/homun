import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { Agent } from '../../../shared/types'
import { api, useStore } from '../store'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Select } from './ui/select'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'

type Versions = Awaited<ReturnType<typeof api.instructionHistory>>

function History({ agent, restore }: { agent: Agent; restore: (body: string) => void }) {
  const { i18n } = useLingui()
  const [open, toggle] = useState(false)
  const [versions, set] = useState<Versions | null>(null)
  const [error, fail] = useState(false)
  const [index, select] = useState(0)
  useEffect(() => {
    if (!open) return
    let active = true
    api.instructionHistory(agent.id).then(rows => { if (active) set(rows) })
      .catch(() => { if (active) fail(true) })
    return () => { active = false }
  }, [open, agent.id])
  const selected = versions?.[index]
  return <>
    <Button size="sm" variant="ghost" aria-expanded={open} data-testid="instruction-history"
      onClick={() => { toggle(!open); select(0); fail(false); set(null) }}>
      <Trans id="instructions.history">Versioni precedenti</Trans>
    </Button>
    {open && <div className="w-full space-y-2">
      <Text size="small" tone="muted"><Trans id="instructions.note">Sul dispositivo restano le ultime 20 versioni, anche se svuoti il campo. Il ripristino conserva la versione attuale.</Trans></Text>
      {error ? <Text role="alert" tone="destructive"><Trans id="instructions.failed">Cronologia non disponibile. Chiudi e riapri per riprovare.</Trans></Text>
        : !versions ? <Text role="status"><Trans id="instructions.loading">Caricamento…</Trans></Text>
        : !selected ? <Text role="status"><Trans id="instructions.empty">Nessuna versione precedente.</Trans></Text>
        : <>
          <label className="flex flex-wrap items-center gap-2">
            <Text size="small"><Trans id="instructions.replaced">Sostituita il</Trans></Text>
            <Select className="w-auto max-w-full" value={index} onChange={e => select(Number(e.target.value))}>
              {versions.map((v, i) => <option key={v.revision} value={i}>
                {new Date(v.replacedAt).toLocaleString(i18n.locale)} · {i + 1}/{versions.length}
              </option>)}
            </Select>
          </label>
          <Card className="max-h-40 overflow-auto whitespace-pre-wrap break-words" tabIndex={0} testId="instruction-preview">
            {selected.body || <Trans id="instructions.blank">Nessuna istruzione</Trans>}
          </Card>
          {selected.body === agent.description
            ? <Text size="small"><Trans id="instructions.same">Identica alla versione attuale.</Trans></Text>
            : <Button size="sm" variant="secondary" data-testid="restore-instructions" onClick={() => restore(selected.body)}>
              <Trans id="instructions.restore">Ripristina questa versione</Trans>
            </Button>}
        </>}
    </div>}
  </>
}

export function InstructionEditor({ agent, dirty, autoSave }: {
  agent: Agent; dirty?: (pending: boolean) => void; autoSave?: boolean
}) {
  const { t } = useLingui()
  const [draft, edit] = useState<{ base: string; value: string } | null>(null)
  const [busy, saving] = useState(false)
  const [error, failed] = useState(false)
  const value = draft?.value ?? agent.description
  const changed = value !== agent.description
  const stale = changed && draft && draft.base !== agent.description
  useEffect(() => {
    dirty?.(changed || busy)
    return () => dirty?.(false)
  }, [changed, busy, dirty])
  async function save(next: string) {
    if (busy || stale) return
    saving(true)
    failed(false)
    try {
      const ok = await api.saveInstructions(agent.id, agent.description, next)
      const current = (await api.listAgents()).find(a => a.id === agent.id)
      if (!current) throw new Error('Missing bot')
      useStore.setState(s => ({ agents: s.agents.map(a => a.id === agent.id ? { ...a, description: current.description } : a) }))
      if (!ok || current.description !== next) throw new Error('Instructions changed')
      edit(null)
    } catch { failed(true) }
    finally { saving(false) }
  }
  const field = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    failed(false)
    edit(e.target.value === agent.description ? null : { base: draft?.base ?? agent.description, value: e.target.value })
  }
  const discard = <Button size="sm" variant="ghost" disabled={busy} onClick={() => { edit(null); failed(false) }}><Trans>Scarta</Trans></Button>
  const warning = stale ? <Text role="alert" tone="destructive"><Trans id="instructions.conflict">Le istruzioni sono cambiate. Copia la bozza prima di scartarla per vedere il testo aggiornato.</Trans></Text>
    : error && <Text role="alert" tone="destructive"><Trans>Salvataggio non riuscito. Riprova.</Trans></Text>
  const history = !changed && !busy && <History key={agent.description} agent={agent} restore={save} />
  if (!autoSave) return <div className="flex flex-col gap-nav-inset mt-2">
    <Textarea rows={3} id="permanent-instructions" aria-label={t`Istruzioni permanenti`} disabled={busy} value={value} onChange={field}
      placeholder={t`Es. Rispondi in italiano, breve. Nei preventivi usa sempre i prezzi senza IVA.`} />
    {warning}
    <div className="flex flex-wrap items-center gap-2">
      {!stale && <Button size="sm" variant="secondary" disabled={busy || !changed} data-testid="save-instructions" onClick={() => save(value)}><Trans>Salva</Trans></Button>}
      {changed && discard}
      {history}
    </div>
  </div>
  return <div className="space-y-2">
    <Textarea min="md" data-testid="bot-instructions" placeholder={t`Descrizione / ruolo del bot (va nel system prompt)`}
      rows={3} disabled={busy} value={value} onBlur={() => { if (changed) void save(value) }} onChange={field} />
    {warning}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Text size="small" tone="muted">{value.length} <Trans>caratteri</Trans></Text>
      {changed && (error || stale) && <div className="flex items-center gap-2">
        {discard}
        {!stale && <Button disabled={busy} size="sm" data-testid="save-instructions" onClick={() => save(value)}><Trans>Salva istruzioni</Trans></Button>}
      </div>}
    </div>
    {history}
  </div>
}
