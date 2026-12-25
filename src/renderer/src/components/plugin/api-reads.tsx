import { useEffect, useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { api, useStore } from '../../store'
import { Section } from '../ui/section'
import { Text } from '../ui/text'
import { Input } from '../ui/input'
import { Button } from '../ui/button'
import { Select } from '../ui/select'
import { FlatList, FlatRow } from '../ui/flat-list'
import type { ActiveRead, ReadEdit, ReadOperation } from '../../../../shared/api-reads'

function description(op: ReadOperation): string {
  return op.method + ' ' + op.url + (op.query ? ' · ' + op.query : '')
}

export function ApiReads(): React.ReactElement {
  const { t } = useLingui()
  const bots = useStore(s => s.agents).filter(a => !a.parentId && !a.archivedAt && !a.deletedAt)
  const [owner, selectOwner] = useState('')
  const [active, list] = useState<ActiveRead[]>([])
  const [json, source] = useState('')
  const [graph, graphql] = useState(false)
  const [endpoint, address] = useState('')
  const [ops, preview] = useState<ReadOperation[]>([])
  const [choice, select] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const credential = useRef<HTMLInputElement>(null)
  const revision = useRef(0)
  const bot = bots.find(a => a.id === owner)
  const op = ops.find(x => description(x) === choice)
  function clear(): void { preview([]); select(''); fail('') }
  async function update(edit: ReadEdit): Promise<void> {
    const n = ++revision.current
    wait(true)
    fail('')
    try {
      const r = await api.apiReads(edit)
      if (n !== revision.current) return
      list(r.active)
      if (r.failed) fail(t`Controlla file, servizio, bot e token. Evita operazioni duplicate.`)
      else if (edit.kind === 'preview') {
        preview(r.preview ?? [])
        if (!r.preview?.length) fail(t`Nessuna lettura compatibile in questo file.`)
      } else if (edit.kind === 'add') {
        select('')
      }
    } catch { if (n === revision.current) fail(t`Operazione non riuscita. Riprova.`) }
    finally { if (n === revision.current) wait(false) }
  }
  useEffect(() => { void update({ kind:'list' }); return () => { revision.current++ } }, [])
  useEffect(() => {
    if (busy || !active.some(op => op.expiresAt)) return
    const generation = revision.current
    let disposed = false
    const refresh = async () => {
      if (document.hidden || generation !== revision.current) return
      try {
        const result = await api.apiReads({kind:'list'})
        if (!disposed && generation === revision.current) list(result.active)
      } catch {
        if (!disposed && generation === revision.current) list(items => items.filter(x => !x.expiresAt || x.expiresAt > Date.now()))
      }
    }
    const timer = window.setTimeout(refresh, 5000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      disposed = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [active, busy])
  async function load(file?: File): Promise<void> {
    clear()
    source('')
    address('')
    graphql(false)
    if (!file) return
    const n = ++revision.current
    wait(true)
    try {
      if (file.size > 1024 * 1024) throw Error()
      const raw = await file.text()
      if (n !== revision.current) return
      const doc = JSON.parse(raw)
      const isGraph = !doc?.openapi && !!(doc?.__schema || doc?.data?.__schema)
      if (!isGraph && !doc?.openapi) throw Error()
      source(raw)
      graphql(isGraph)
      if (!isGraph) await update({kind:'preview', json:raw, endpoint:''})
    } catch { if (n === revision.current) fail(t`Scegli un file JSON valido di massimo 1 MiB.`) }
    finally { if (n === revision.current) wait(false) }
  }
  return <div className="flex flex-col gap-section">
    <Section title={<Trans>Operazioni disponibili</Trans>}>
      <Text size="small" tone="muted"><Trans>Valide finché il servizio di Homun resta attivo. Solo nella chat diretta del bot scelto, con conferma a ogni richiesta.</Trans></Text>
      {active.length ? <FlatList>{active.map(a =>
        <FlatRow key={a.id} title={bots.find(b => b.id === a.owner)?.name ?? a.owner}
          detail={<Text className="break-all" size="small">{description(a)}{a.expiresAt && <> · <Trans>Bearer monouso</Trans></>}</Text>}
          trailing={<Button variant="secondary" size="sm" disabled={busy} onClick={() => void update({kind:'remove',id:a.id})}><Trans>Rimuovi</Trans></Button>} />
      )}</FlatList> : <Text tone="muted">{busy ? <Trans>Caricamento…</Trans> : <Trans>Nessuna operazione attiva.</Trans>}</Text>}
    </Section>
    <Section title={<Trans>OpenAPI o GraphQL</Trans>}>
      <Text size="small" tone="muted"><Trans>File JSON locale, senza segreti. Solo GET e query senza parametri. L’anteprima non contatta il servizio.</Trans></Text>
      <Input type="file" accept=".json,application/json" aria-label={t`Specifica API`} disabled={busy}
        onChange={e => void load(e.target.files?.[0])} />
      {graph && <div className="flex items-center gap-2">
        <Input aria-label={t`Indirizzo GraphQL`} placeholder={t`Indirizzo GraphQL`} value={endpoint} disabled={busy}
          onChange={e => { clear(); address(e.target.value) }} />
        <Button variant="secondary" disabled={!endpoint || busy} onClick={() => void update({kind:'preview',json,endpoint})}><Trans>Anteprima</Trans></Button>
      </div>}
      {ops.length > 0 && <>
        <Select aria-label={t`Operazione`} disabled={busy} value={choice} onChange={e => select(e.target.value)}>
          <option value=""><Trans>Scegli una lettura</Trans></option>
          {ops.map(x => <option key={description(x)} value={description(x)}>{description(x)}</option>)}
        </Select>
        <Select aria-label={t`Bot`} disabled={busy} value={owner} onChange={e => selectOwner(e.target.value)}>
          <option value=""><Trans>Scegli il bot</Trans></option>
          {bots.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        {op && bot && <>
          <Text weight="medium" className="break-all">{bot.name} · {description(op)}</Text>
          <Text size="small" tone="muted"><Trans>Verifica che il servizio sia di sola lettura. Il modello del bot vedrà la destinazione e la risposta. Il servizio può applicare costi.</Trans></Text>
          <div className="space-y-2" key={JSON.stringify([owner, choice])}>
            <label className="block space-y-1">
              <Text as="span" size="small">{op.requiresBearer ? <Trans>Token Bearer richiesto</Trans> : <Trans>Token Bearer facoltativo</Trans>}</Text>
              <Input ref={credential} type="password" autoComplete="off" disabled={busy} spellCheck={false}
                placeholder={new URL(op.url).hostname} />
            </label>
            <Text size="small" tone="muted"><Trans>Inserisci solo un token di lettura per questo dominio. Resta in memoria per una chiamata, al massimo 10 minuti. La risposta può raggiungere un modello cloud.</Trans></Text>
          </div>
          <div className="flex justify-end gap-2">
            <Button disabled={busy} variant="ghost" onClick={() => select('')}><Trans>Annulla</Trans></Button>
            <Button disabled={busy} onClick={() => {
              const bearer = credential.current?.value
              if (credential.current) credential.current.value = ''
              void update({kind:'add',json,endpoint,owner,operation:op,...(bearer ? {bearer} : {})})
            }}><Trans>Aggiungi al bot</Trans></Button>
          </div>
        </>}
      </>}
      {error && <Text role="alert" tone="destructive">{error}</Text>}
    </Section>
  </div>
}
