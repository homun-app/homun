import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { ChevronLeft, ChevronRight, RotateCw, Scan } from 'lucide-react'
import { findPage, openMedia, paint, type Media } from '../../lib/preview/media'
import { kindOf, type View } from '../../../../shared/preview-formats'
import { MiB } from '../../../../shared/sheets/model'
import { Jump, Tool, Tools } from './preview-tools'
import { Button } from './button'

export function MediaPreview({ file, view }: { file: File; view: View }) {
  const { t } = useLingui()
  const [media, set] = useState<Media>()
  const [error, fail] = useState('')
  const [revision, retry] = useState(0)
  const [state, update] = useState({ ...view })
  const [status, report] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const delay = useRef(0)
  const previousQuery = useRef(view.query)
  const search = useRef<AbortController | null>(null)
  const pdf = media && 'pdf' in media ? media.pdf : undefined
  const { page, zoom, turn, query } = state
  function change(patch: Partial<View>) {
    Object.assign(view, patch)
    update({ ...view })
  }
  function go(n: number) {
    if (!pdf) return
    clearTimeout(delay.current)
    search.current?.abort()
    report('')
    change({ page: Math.max(1, Math.min(n, pdf.numPages)), x: 0, y: 0 })
    box.current?.scrollTo(0, 0)
  }
  useEffect(() => {
    const controller = new AbortController()
    const failed = () => {
      if (controller.signal.aborted) return
      fail(t`File non leggibile. Controlla il formato e la protezione del documento.`)
      controller.abort()
    }
    openMedia(file, kindOf(file) === 'pdf', controller.signal, failed)
      .then((result) => {
        if (!controller.signal.aborted) set(result)
      })
      .catch((e) => {
        if (e.name === 'PasswordException' && !controller.signal.aborted) {
          fail(t`PDF protetto da password.`)
          controller.abort()
        } else failed()
      })
    return () => controller.abort()
  }, [file, revision, t])
  useEffect(() => {
    const el = box.current
    if (!media || !el || error) return
    let cancel: () => void, timer: number
    const draw = () => {
      cancel?.()
      cancel = paint(media, page, zoom, turn, el, file.name, () => fail(t`Anteprima non disponibile.`))
    }
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(draw, 90)
    })
    observer.observe(el)
    const restore = new MutationObserver(() => {
      el.scrollTo(view.x, view.y)
    })
    restore.observe(el, { childList: true })
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      restore.disconnect()
      cancel?.()
    }
  }, [media, page, zoom, turn, file, view, error, t])
  async function find(step: number) {
    clearTimeout(delay.current)
    search.current?.abort()
    if (!pdf || !query.trim()) return
    const controller = (search.current = new AbortController())
    report(t`Cerco…`)
    try {
      const n = await findPage(pdf, page, query, step, controller.signal)
      if (controller.signal.aborted) return
      if (n && n !== page) go(n)
      report(n ? t`Pagina ${n}` : t`Nessun risultato.`)
    } catch {
      if (!controller.signal.aborted) report(t`Ricerca non disponibile.`)
    }
  }
  useEffect(() => {
    report('')
    // Reopening a draft restores the page, even after moving past a match.
    if (query !== previousQuery.current) {
      previousQuery.current = query
      delay.current = window.setTimeout(() => void find(0), 350)
    }
    return () => {
      clearTimeout(delay.current)
      search.current?.abort()
    }
  }, [pdf, query])
  if (error)
    return (
      <div className="m-auto p-4 text-small">
        <p role="alert">{error}</p>
        <Button
          variant="secondary"
          onClick={() => {
            set(undefined)
            fail('')
            retry(revision + 1)
          }}
        >{t`Riprova`}</Button>
      </div>
    )
  if (!media) return <p role="status" className="m-auto text-small">{t`Lettura in corso…`}</p>
  return (
    <>
      <Tools state={state} change={change} search={pdf ? t`Cerca nel PDF…` : undefined} status={status} find={find}>
        <Tool
          label={t`Adatta alla vista`}
          run={() => {
            change({ zoom: 100, x: 0, y: 0 })
            box.current?.scrollTo(0, 0)
          }}
        >
          <Scan className="size-4" />
        </Tool>
        <Tool label={t`Ruota a destra`} run={() => change({ turn: (turn + 90) % 360 })}>
          <RotateCw className="size-4" />
        </Tool>
      </Tools>
      <div
        key={page}
        ref={box}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto bg-muted p-5"
        onScroll={(e) => {
          view.x = e.currentTarget.scrollLeft
          view.y = e.currentTarget.scrollTop
        }}
        onKeyDown={(e) => {
          if (pdf && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault()
            go(page + (e.key === 'ArrowRight' ? 1 : -1))
          }
        }}
      />
      <div className="flex flex-wrap items-center gap-1 p-2 text-small">
        {pdf ? (
          <>
            <span className="mr-auto text-muted-foreground">{t`PDF · Sola lettura`}</span>
            <Tool label={t`Pagina precedente`} disabled={page <= 1} run={() => go(page - 1)}>
              <ChevronLeft className="size-4" />
            </Tool>
            <Jump label={t`Pagina`} value={page} go={go} /> / {pdf.numPages}
            <Tool label={t`Pagina successiva`} disabled={page >= pdf.numPages} run={() => go(page + 1)}>
              <ChevronRight className="size-4" />
            </Tool>
          </>
        ) : (
          'image' in media && (
            <>
              {file.size > 20 * MiB ? t`Anteprima ridotta` : t`Immagine`} · {media.image.width} × {media.image.height}
            </>
          )
        )}
      </div>
    </>
  )
}
