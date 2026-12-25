import { useEffect, useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { SkillTransferPreview } from '../../../../shared/types'
import { Button } from '../ui/button'
import { ReviewDetails, ReviewDialogContent, ReviewFiles, ReviewList } from '../ui/review'
import { Text } from '../ui/text'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'

interface TransferProps {
  mode: 'copy' | 'link' | 'export'
  names: string[]
  localNames?: string[]
  load(): Promise<SkillTransferPreview[]>
  confirm(items: SkillTransferPreview[]): Promise<void>
  close(): void
}

export function SkillTransferDialog(props: TransferProps): React.ReactNode {
  const { t } = useLingui()
  // Keep the selection, mode and callbacks together for this review.
  const [{ mode, names, localNames, load, confirm, close }] = useState(props)
  const [items, setItems] = useState<SkillTransferPreview[]>([])
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [trigger] = useState(() => typeof document !== 'undefined' ? document.activeElement : null)
  const submitted = useRef(false)
  const exporting = mode === 'export'

  const incomplete = t`Anteprima incompleta. Ricontrolla la selezione.`
  const unavailable = t`Impossibile leggere i file. Riapri l’anteprima.`
  useEffect(() => {
    let current = true
    void load().then(rows => {
      if (!current) return
      if (rows.length !== names.length || !rows.length ||
          names.some(name => rows.filter(row => row.name === name).length !== 1) ||
          rows.some(row => !row.digest || !row.files.length)) {
        throw new Error(incomplete)
      }
      setItems(rows)
    }).catch((error: unknown) => {
      if (current) setFailure((error instanceof Error && error.message) || unavailable)
    })
    return () => { current = false }
  }, [load, names, incomplete, unavailable])

  const apply = async (): Promise<void> => {
    if (submitted.current || !items.length || failure) return
    submitted.current = true
    setBusy(true)
    try {
      await confirm(items)
      close()
    } catch (error) {
      setFailure(error instanceof Error && error.message || t`Trasferimento non completato. Riapri l’anteprima.`)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
      <ReviewDialogContent wide onCloseAutoFocus={event => {
        if (trigger instanceof HTMLElement && trigger.isConnected) {
          event.preventDefault()
          trigger.focus()
        }
      }} showCloseButton={false} data-testid="skill-transfer-preview">
        <DialogHeader>
          <DialogTitle>{exporting ? t`Esporta skill` : t`Importa skill`}</DialogTitle>
          <DialogDescription>
            {exporting
              ? t`I file saranno copiati in chiaro. Controlla che non contengano credenziali o dati privati.`
              : mode === 'link'
                ? t`Le skill resteranno disattivate. Il collegamento in sola lettura seguirà le modifiche della cartella originale.`
                : t`I file verranno copiati in chiaro nella libreria. Le skill resteranno disattivate.`}
            {!exporting && <span className="block"><Trans>Per usarle, scegli i bot e attiva le skill nella libreria.</Trans></span>}
          </DialogDescription>
        </DialogHeader>
        {failure ? (
          <Text role="alert" className="break-words" size="small" tone="destructive">{failure}</Text>
        ) : !items.length ? (
          <Text role="status" size="small" tone="muted"><Trans>Preparazione dell’anteprima…</Trans></Text>
        ) : (
          <ReviewList>
            {items.map(item => (
              <section key={item.name}>
                <Text as="div" size="small" className="space-y-2 break-words">
                  <Text as="h3" weight="medium">{item.name}</Text>
                  <ReviewDetails rows={[
                    { label: <Trans>Origine</Trans>, value: item.source },
                    { label: <Trans>Destinazione</Trans>, value: item.destination }
                  ]} />
                  {localNames?.includes(item.name) && (
                    <Text size="small" tone="muted"><Trans>Solo su richiesta con</Trans> <code>/{item.name}</code></Text>
                  )}
                  <ReviewFiles files={item.files} />
                </Text>
              </section>
            ))}
          </ReviewList>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close} data-testid="skill-transfer-cancel">
            {failure ? t`Chiudi` : t`Annulla`}
          </Button>
          {!failure && (
            <Button disabled={!items.length || busy} onClick={() => void apply()} data-testid="skill-transfer-confirm">
              {busy ? t`Attendi…` : exporting ? t`Conferma esportazione` : t`Conferma importazione`}
            </Button>
          )}
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>
  )
}
