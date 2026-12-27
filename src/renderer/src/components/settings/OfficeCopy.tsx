// The whole Homun in a folder the person owns: save it, or open one here.
import { useRef, useState } from 'react'
import { Plural, Trans } from '@lingui/react/macro'
import type { CopyMade, CopySeen } from '../../../../shared/types'
import { NEWER_COPY } from '../../../../shared/types/copy'
import { api } from '../../store'
import { Button } from '../ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { ReviewDialogContent, ReviewHeading, ReviewList } from '../ui/review'
import { Text } from '../ui/text'
import { SettingsGroup } from './SettingsGroup'
import { SettingsRow } from './SettingsRow'

type Counts = Pick<CopySeen, 'notes' | 'routines' | 'squads' | 'documents' | 'messages'> & { bots: number; files: number | null }

function Contents({ bots, notes, routines, squads, documents, messages, files }: Counts) {
  return <>
    <Plural value={bots} one="# assistente" other="# assistenti" />
    {notes > 0 && <>{' · '}<Plural value={notes} one="# ricordo" other="# ricordi" /></>}
    {routines > 0 && <>{' · '}<Plural value={routines} one="# processo" other="# processi" /></>}
    {squads > 0 && <>{' · '}<Plural value={squads} one="# squadra" other="# squadre" /></>}
    {documents > 0 && <>{' · '}<Plural value={documents} one="# documento" other="# documenti" /></>}
    {messages > 0 && <>{' · '}<Plural value={messages} one="# messaggio" other="# messaggi" /></>}
    {!!files && <>{' · '}<Plural value={files} one="# file" other="# file" /></>}
  </>
}

export function OfficeCopy() {
  const [busy, setBusy] = useState<'save' | 'review' | 'open'>()
  const [made, setMade] = useState<CopyMade>()
  const [seen, setSeen] = useState<CopySeen>()
  const [status, report] = useState<'unsaved' | 'invalid' | 'newer' | 'created' | 'existing' | 'failed'>()
  const [waiting, setWaiting] = useState(0)
  const [later, setLater] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  async function run(step: 'save' | 'review' | 'open') {
    if (busy) return
    setBusy(step)
    setMade(undefined)
    report(undefined)
    try {
      if (step === 'save') setMade(await api.copySave() ?? undefined)
      else if (step === 'review') setSeen(await api.copyReview() ?? undefined)
      else {
        const opened = await api.copyOpen()
        setWaiting(opened.waiting)
        setLater(!!opened.filesLater)
        report(opened.status)
        setSeen(undefined)
      }
    } catch (e) { report(step === 'save' ? 'unsaved' : String(e).includes(NEWER_COPY) ? 'newer' : step === 'review' ? 'invalid' : 'failed') }
    finally { setBusy(undefined) }
  }

  const message = status && <Text role="status" size="small" tone={status === 'created' || status === 'existing' ? 'ok' : 'destructive'} data-testid="copy-status">
    {status === 'unsaved' ? <Trans>Copia non salvata. Controlla lo spazio e la cartella, poi riprova.</Trans>
      : status === 'invalid' ? <Trans>Questa cartella non è una copia di Homun, oppure è incompleta o modificata.</Trans>
      : status === 'newer' ? <Trans>Questa copia è stata fatta con una versione più recente di Homun. Aggiorna Homun e riprova.</Trans>
      : status === 'created' ? <><Trans>Copia aperta. Trovi gli assistenti nella barra laterale.</Trans>{waiting > 0 && <>{' '}<Plural value={waiting} one="# ricordo attende la tua conferma in Memoria." other="# ricordi attendono la tua conferma in Memoria." /></>}{later && <>{' '}<Trans>I file arrivano nel computer degli assistenti appena si accende.</Trans></>}</>
      : status === 'existing' ? <Trans>Questa copia è già stata aperta qui.</Trans>
      : <Trans>Copia non aperta. Qui non è cambiato niente. Controlla lo spazio e riprova.</Trans>}
  </Text>

  return <SettingsGroup label={<Trans>Il tuo Homun, sempre tuo</Trans>}>
    <SettingsRow title={<Trans>Salva tutto in una cartella</Trans>}
      description={<Trans>Assistenti, conversazioni, memoria, processi, documenti e file, da aprire con qualunque programma. Sono in chiaro, anche se hai protetto le chat: conserva la cartella in un luogo privato.</Trans>}
      control={<Button size="sm" variant="secondary" disabled={!!busy} data-testid="copy-save" onClick={() => run('save')}>
        {busy === 'save' ? <Trans>Salvo…</Trans> : <Trans>Scegli dove</Trans>}</Button>} />
    {made && <div role="status" data-testid="copy-made">
      <Text size="small" tone="ok"><Trans>Copia salvata</Trans>{' · '}<Contents {...made} /></Text>
      <Text size="small" tone="muted" className="break-all"><bdi>{made.folder}</bdi></Text>
      {made.files === null && <Text size="small"><Trans>I file degli assistenti non ci sono: il loro computer non era disponibile. Accendilo e salva di nuovo.</Trans></Text>}
      {made.skipped > 0 && <Text size="small"><Plural value={made.skipped} one="# elemento escluso, indicato nel file LEGGIMI." other="# elementi esclusi, indicati nel file LEGGIMI." /></Text>}
    </div>}
    <SettingsRow title={<Trans>Apri una copia</Trans>}
      description={<Trans>Ritrova qui il lavoro fatto su un altro computer. Si aggiunge a quello che c’è già.</Trans>}
      control={<Button size="sm" variant="secondary" ref={trigger} disabled={!!busy} data-testid="copy-review" onClick={() => run('review')}>
        {busy === 'review' ? <Trans>Controllo…</Trans> : <Trans>Scegli cartella</Trans>}</Button>} />
    {!seen && message}
    {seen && <Dialog open onOpenChange={v => { if (!v && !busy) { setSeen(undefined); report(undefined) } }}>
      <ReviewDialogContent data-testid="copy-dialog"
        onCloseAutoFocus={e => { if (trigger.current) { e.preventDefault(); trigger.current.focus() } }}
        onOpenAutoFocus={e => { e.preventDefault(); document.getElementById('copy-heading')?.focus() }}>
        <DialogHeader><DialogTitle><ReviewHeading id="copy-heading"><Trans>Apri questa copia?</Trans></ReviewHeading></DialogTitle></DialogHeader>
        <Text className="break-words">{seen.names.map((name, i) => <span key={i}>{i > 0 && ', '}<bdi>{name}</bdi></span>)}</Text>
        <Text size="small"><Contents bots={seen.names.length} {...seen} /></Text>
        {seen.shared.length > 0 && <>
          <Text size="small"><Trans>Memoria comune. Vale per tutti i tuoi assistenti, anche quelli già presenti:</Trans></Text>
          <ReviewList><ul data-testid="copy-shared">{seen.shared.map((note, i) => <li key={i}><Text size="small" className="break-words whitespace-pre-wrap"><bdi>{note}</bdi></Text></li>)}</ul></ReviewList>
        </>}
        <Text size="small"><Trans>Apri solo una copia fatta da te: i suoi ricordi guideranno gli assistenti.</Trans></Text>
        <Text size="small" tone="muted"><Trans>I processi arrivano in pausa e ogni assistente chiede prima di agire. Le conversazioni si possono rileggere, ma le vecchie richieste non ripartono. Permessi, chiavi, collegamenti e modelli non fanno parte della copia.</Trans></Text>
        {seen.existing && <Text size="small"><Trans>Questa copia è già stata aperta qui.</Trans></Text>}
        {message}
        <DialogFooter>
          <Button variant="secondary" disabled={!!busy} onClick={() => { setSeen(undefined); report(undefined) }}><Trans>Annulla</Trans></Button>
          <Button data-testid="copy-open" disabled={!!busy || seen.existing} onClick={() => run('open')}>
            {busy === 'open' ? <Trans>Apro…</Trans> : <Trans>Apri la copia</Trans>}</Button>
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>}
  </SettingsGroup>
}
