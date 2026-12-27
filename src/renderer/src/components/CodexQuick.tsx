import { X } from 'lucide-react'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsNote, SettingsRow } from './settings/SettingsRow'
import { useEffect, useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { QuickAction, QuickReply } from '../../../shared/codex-quick'
import { api } from '../store'
import { Button } from './ui/button'

function useSession(initial?: QuickReply) {
  const [info, setInfo] = useState(initial)
  const sequence = useRef(0)
  async function run(action: QuickAction): Promise<void> {
    const current = ++sequence.current
    if (action === 'connect') setInfo({ status: 'connecting' })
    const result = await api.codexQuick(action).catch((): QuickReply => ({ status: 'failed' }))
    if (current === sequence.current) setInfo(result)
  }
  useEffect(() => {
    void run('status')
    return () => { sequence.current++ }
  }, [])
  useEffect(() => {
    if (!info || !['connecting','waiting','busy'].includes(info.status)) return
    const timer = setTimeout(() => { void run('status') }, 1200)
    return () => clearTimeout(timer)
  }, [info])
  return { info, run }
}

export function CodexSubscription({ initial }: { initial?: QuickReply }): React.ReactElement | null {
  const { info, run } = useSession(initial)
  if (!info || info.status === 'unavailable') return null
  const ready = info.status === 'ready' || info.status === 'busy'
  const pending = info.status === 'waiting' || info.status === 'connecting'
  return (
    <SettingsGroup label={<Trans>Abbonamento ChatGPT</Trans>}>
      <div>
        <SettingsRow
          title={<Trans>ChatGPT, Codex</Trans>}
          description={<Trans>Solo per domande al volo, non per i bot. OpenAI riceve il testo che invii e valgono i limiti del tuo piano.</Trans>}
          control={<Button size="sm" variant="secondary" onClick={() => void run(ready || pending ? 'disconnect' : 'connect')}>
            {ready ? <Trans>Disconnetti</Trans> : pending ? <Trans>Annulla</Trans> : <Trans>Collega abbonamento</Trans>}
          </Button>}
        />
        <div role="status">
          {info.status === 'failed' && <SettingsNote tone="destructive"><Trans>Sessione interrotta. Verifica la versione di Codex e l’accesso con codice dispositivo.</Trans></SettingsNote>}
          {info.status === 'connecting' && <SettingsNote><Trans>Verifico la sessione…</Trans></SettingsNote>}
          {info.status === 'waiting' && <>
            <SettingsNote><Trans>Inserisci il codice solo su auth.openai.com. Non condividerlo.</Trans></SettingsNote>
            <SettingsNote><span className="flex items-center gap-3">
              <Text as="span" weight="medium" className="select-text">{info.code}</Text>
              <Button size="sm" variant="secondary" onClick={() => void run('open')}><Trans>Apri ChatGPT</Trans></Button>
            </span></SettingsNote>
          </>}
          {ready && <SettingsNote><Trans>Collegato fino alla chiusura di Homun. In chat premi ⌘K e scegli Codex.</Trans></SettingsNote>}
        </div>
      </div>
    </SettingsGroup>
  )
}

export function CodexQuestion({ children, close }: { children: React.ReactNode; close: () => void }): React.ReactElement {
  const { t } = useLingui()
  const { info, run } = useSession()
  const [selected, select] = useState(false)
  const [text, edit] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const [answer, show] = useState('')
  const [busy, wait] = useState(false)
  const [failed, fail] = useState(false)
  async function ask(): Promise<void> {
    if (!text.trim() || text.length > 8000 || busy || failed) return
    wait(true)
    show('')
    try {
      const result = await api.codexQuick('ask', text.trim())
      if (!result.answer) fail(true)
      else show(result.answer)
    } catch { fail(true) }
    finally { wait(false) }
  }
  if (!selected && info?.status !== 'ready') return <>{children}</>
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">
        <Button size="sm" variant={selected ? 'ghost' : 'secondary'} aria-pressed={!selected} disabled={busy}
          onClick={() => { select(false); fail(false); void run('status') }}><Trans>Bot</Trans></Button>
        <Button size="sm" variant={selected ? 'secondary' : 'ghost'} aria-pressed={selected}
          onClick={() => select(true)}><Trans>Codex</Trans></Button>
        {selected && <Button className="ml-auto" size="sm" variant="ghost" icon aria-label={t`Chiudi`}
          onClick={close}><X className="size-4" /></Button>}
      </div>
      {!selected ? children : (
        <div className="space-y-2">
          <Textarea ref={field} autoFocus rows={text.includes('\n') ? 8 : 2} className="max-h-48 overflow-y-auto" aria-invalid={text.length > 8000} disabled={busy} aria-label={t`Domanda a Codex`}
            min="sm"
            value={text} onChange={e => { edit(e.target.value); show('') }} />
          {(text.includes('\n') || text.length >= 7500) && <Text size="small" role="status" tone={text.length > 8000 ? 'destructive' : 'muted'}>{text.length} / 8000</Text>}
          <div className="flex items-center justify-between gap-3">
            <Text size="small" tone="muted"><Trans>Solo questo testo a OpenAI. Si applicano limiti ed eventuali costi del piano.</Trans></Text>
            {busy ? <Button size="sm" variant="secondary" onClick={() => void run('disconnect')}><Trans>Interrompi e disconnetti</Trans></Button>
              : <Button size="sm" disabled={!text.trim() || text.length > 8000 || failed} onClick={() => void ask()}><Trans>Invia a Codex</Trans></Button>}
          </div>
          <div role="status" className="max-h-64 select-text overflow-y-auto whitespace-pre-wrap break-words">
            {failed ? <Trans>Risposta non disponibile. Ricollega ChatGPT in Impostazioni › Modelli.</Trans> : busy ? <Trans>pensando…</Trans> : answer}
          </div>
          {answer && !failed && !busy && <Button size="sm" variant="secondary" onClick={() => {
            edit([t`Domanda precedente`, text.trim(), '', t`Risposta di Codex`, answer, '', t`Nuova domanda`, ''].join('\n'))
            show('')
            requestAnimationFrame(() => {
              const input = field.current
              if (!input) return
              input.focus()
              input.setSelectionRange(input.value.length, input.value.length)
              input.scrollTop = input.scrollHeight
            })
          }}><Trans>Modifica e approfondisci</Trans></Button>}
        </div>
      )}
    </div>
  )
}
