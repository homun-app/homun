import { useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { MissionDocument } from '../../../shared/types/groups'
import { api } from '../store'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Text } from './ui/text'

type Check = { status: 'pending' | 'missing' | 'invalid' | 'changed' } |
  { status: 'ok'; document: MissionDocument; token: string }

export function useDocumentChecks() {
  const [checks, update] = useState<Record<number, Check | null>>({})
  const generation = useRef<Record<number, number>>({})
  return (key: number) => {
    const check = checks[key]
    const set = (next: Check | null) => update(previous => ({ ...previous, [key]: next }))
    const advance = () => (generation.current[key] = (generation.current[key] ?? 0) + 1)
    function reset() { advance(); set(null) }
    async function inspect(file: File, group: number, citation: string, excerpt: string, info?: {root: number; version: number; document: MissionDocument | null}) {
      const current = advance()
      set({status: 'pending'})
      try {
        if (!file.size || file.size > 5 * 1024 ** 2) throw Error()
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',').pop()!)
          reader.onerror = reject
          reader.readAsDataURL(file)
        })
        const result = await api.groupDocument(group, file.name, data, citation, excerpt, info?.root ?? 0, info?.version ?? 0)
        if (current !== generation.current[key]) return
        if ('error' in result) set({ status: result.error })
        else if (info?.document && result.document.sha256 !== info.document.sha256) set({ status: 'changed' })
        else set({ status: 'ok', ...result })
      } catch {
        if (current === generation.current[key]) set({status: 'invalid'})
      }
    }
    return { check, reset, inspect, token: check?.status === 'ok' ? check.token : undefined }
  }
}

export function MissionDocumentField({ verification, original, select }: {
  verification: ReturnType<ReturnType<typeof useDocumentChecks>>
  original?: MissionDocument
  select?: (file: File) => void
}) {
  const { t } = useLingui()
  const input = useRef<HTMLInputElement>(null)
  const { check, reset } = verification
  const doc = original ?? (check?.status === 'ok' ? check.document : null)
  const messages = {
    pending: t`Verifica in corso…`, changed: t`Il file è diverso. Seleziona la versione originale.`,
    missing: t`Estratto assente. Controlla il testo e riprova.`,
    invalid: t`File non leggibile. Usa PDF, DOCX, TXT, MD o CSV fino a 5 MB.`,
    ok: original ? t`Versione originale confermata` : t`Estratto trovato`
  }
  return (
    <div className="flex flex-col gap-1 wrap-anywhere" data-testid="mission-document">
      {doc && <Text size="small" weight="medium">{doc.name} · {doc.unit === 'page' ? t`Pagina ${doc.position}` : t`Riga ${doc.position}`}</Text>}
      {select && <>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="file" className="hidden" hidden ref={input} accept=".txt,.md,.csv,.pdf,.docx" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) select(file)
          }} />
          <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}>
            {original ? t`Confronta originale` : t`Collega documento`}
          </Button>
          {!original && check && <Button type="button" size="sm" variant="secondary" onClick={reset}><Trans>Rimuovi</Trans></Button>}
          {check && <span role="status"><Text size="small" tone={['pending','ok'].includes(check.status) ? 'muted' : 'destructive'}>{messages[check.status]}</Text></span>}
        </div>
        {!original && <Text size="caption" tone="muted"><Trans>Il file resta sul computer. Alla squadra arrivano solo riferimento ed estratto.</Trans></Text>}
        {original && !check && <Text size="caption" tone="muted"><Trans>Seleziona di nuovo il file per confermare la versione prima di accettare.</Trans></Text>}
      </>}
    </div>
  )
}
