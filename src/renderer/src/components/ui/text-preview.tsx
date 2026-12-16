import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { ChevronLeft, ChevronRight, WrapText } from 'lucide-react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import DOMPurify from 'dompurify'
import { kindOf, type SectionRequest, type Section, type View, type Outline } from '../../../../shared/preview-formats'
import { extension, MiB, type Issue } from '../../../../shared/sheets/model'
import { Button } from './button'
import { Select } from './select'
import { Jump, Tool, Tools } from './preview-tools'

const Word = memo(function Word({ html }: { html: string }) {
  const element = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const fragment = DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS:
        'p br h1 h2 h3 h4 h5 h6 strong b em i code pre blockquote ol ul li table thead tbody tr th td hr del s sub sup span u img'.split(
          ' '
        ),
      ALLOWED_ATTR: ['colspan', 'rowspan', 'alt', 'src'],
      ALLOW_DATA_ATTR: false
    })
    if (!fragment) return
    for (const image of fragment.querySelectorAll('img')) {
      if (!/^data:image\/(png|jpeg|webp|gif|bmp);base64,/i.test(image.getAttribute('src') ?? '')) image.remove()
    }
    element.current!.replaceChildren(fragment)
  }, [html])
  return <div ref={element} className="page-prose" />
})

function highlight(line: string) {
  if (line.length > 4096) return line
  return line
    .split(
      /(\/\/.*|#.*|--.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:\d+(?:\.\d+)?|def|async|await|func|function|fn|let|var|const|public|private|import|from|class|extends|return|if|else|elif|for|in|of|try|except|catch|while|break|continue|struct|type|enum|impl|pub|use|mod|mut|int|void|new|true|false|null|none|package|select|where|join|order|by|group|as|insert|into|and|or|end|do|match|case|switch|export)\b)/gi
    )
    .map((value, i) =>
      i % 2 ? (
        <span
          key={i}
          className={
            /^(\/\/|#|--)/.test(value)
              ? 'italic text-muted-foreground'
              : /^['"0-9]/.test(value)
                ? 'text-primary'
                : 'font-semibold text-chart-3'
          }
        >
          {value}
        </span>
      ) : (
        value
      )
    )
}

export const Source = memo(function Source({ block, start, color }: { block: Section; start: number; color: boolean }) {
  return (
    <>
      {block.lines.map((line, i) => (
        <div key={i} data-line={start + i} className="flex">
          <span
            aria-hidden
            className="sticky left-0 w-20 shrink-0 select-none bg-muted px-3 text-right text-muted-foreground"
          >
            {start + i}
          </span>
          <span className="min-w-0 px-3">{color ? highlight(line) : line}</span>
        </div>
      ))}
    </>
  )
})

function matches(root: HTMLElement, query: string) {
  const ranges: Range[] = []
  if (!query.trim()) return ranges
  const needle = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const rx = new RegExp(needle, 'giu')
  // A phrase may span several syntax tokens or inline formatting nodes.
  // Never concatenate different rows or match the line-number gutter.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const groups = new Map<Element, Text[]>()
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (!node.length || node.parentElement?.closest('[aria-hidden]')) continue
    const parent = node.parentElement?.closest('[data-line],p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote') ?? root
    const nodes = groups.get(parent) ?? []
    nodes.push(node)
    groups.set(parent, nodes)
  }
  for (const nodes of groups.values()) {
    const text = nodes.map((n) => n.data).join('')
    let i = 0,
      offset = 0
    for (const match of text.matchAll(rx)) {
      const range = new Range()
      while (offset + nodes[i].length <= match.index) offset += nodes[i++].length
      range.setStart(nodes[i], match.index - offset)
      const end = match.index + match[0].length
      while (offset + nodes[i].length < end) offset += nodes[i++].length
      range.setEnd(nodes[i], end - offset)
      ranges.push(range)
      if (ranges.length >= 10000) return ranges
    }
  }
  return ranges
}

export function TextPreview({ file, view, messages }: { file: File; view: View; messages: Record<Issue, string> }) {
  const { t } = useLingui()
  const kind = kindOf(file)
  const word = kind === 'word'
  const [block, set] = useState<Section>()
  const [issue, fail] = useState<Issue>()
  const [state, update] = useState({ ...view })
  const [index, select] = useState(0)
  const [ranges, results] = useState<Range[]>([])
  const [headings, outline] = useState<Outline[]>([])
  const box = useRef<HTMLDivElement>(null)
  const reader = useRef<Worker | null>(null)
  const timer = useRef(0)
  const { start, line, plain, wrap, query, zoom } = state
  const markdown = kind === 'markdown' && !block?.partial
  const source = !block?.html && (!markdown || plain)
  const code = kind === 'code'
  const last = start + (block?.lines.length ?? 0) - 1
  const entries = markdown ? headings : block?.outline
  function change(patch: Partial<View>) {
    Object.assign(view, patch)
    update({ ...view })
  }
  function stop() {
    clearTimeout(timer.current)
    reader.current?.terminate()
    reader.current = null
  }
  function read(next = false) {
    results([])
    set(undefined)
    fail(undefined)
    if (!next || !reader.current) {
      stop()
      reader.current =
        word && file.size <= 4 * MiB
          ? new Worker(new URL('../../lib/preview/word.worker.ts', import.meta.url), { type: 'module' })
          : new Worker(new URL('../../lib/preview/section.worker.ts', import.meta.url), { type: 'module' })
    }
    const worker = reader.current
    const error = (issue: Issue) => {
      if (reader.current === worker) {
        stop()
        fail(issue)
      }
    }
    worker.onmessage = ({ data }: MessageEvent<Section | { issue: Issue }>) => {
      if (reader.current !== worker) return
      clearTimeout(timer.current)
      if ('issue' in data) return error(data.issue)
      set(data)
      if (!data.more) stop()
    }
    worker.onerror = () => error('invalid')
    timer.current = window.setTimeout(() => error('timeout'), 30000)
    const request: SectionRequest | 'next' = next ? 'next' : { file, start: view.start }
    worker.postMessage(request)
  }
  useEffect(() => {
    read()
    return stop
  }, [file])
  function move(n: number, next = false, back = false) {
    if (!back) {
      view.history.push(start)
      if (view.history.length > 50) view.history.shift()
    }
    change({ start: n, line: n, x: 0, y: 0 })
    read(next)
  }
  function jump(n: number) {
    if (block?.partial && (n < start || n > last)) return move(n)
    const target = Math.min(last, n)
    change({ line: target })
    box.current?.querySelector('[data-line="' + target + '"]')?.scrollIntoView({ block: 'center' })
  }
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !block) return
    el.scrollTo(view.x, view.y)
    if (markdown && !plain)
      outline(
        Array.from(el.querySelectorAll('h1,h2,h3,h4,h5,h6'), (h, i) => ({ line: i + 1, label: h.textContent ?? '' }))
      )
    if (source && markdown)
      outline(
        block.lines.flatMap((s, i) => (/^#{1,6}\s/.test(s) ? [{ line: i + 1, label: s.replace(/^#+\s+/, '') }] : []))
      )
  }, [block, plain, markdown, source, view])
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !source) return
    const row = el.querySelector('[data-line="' + line + '"]')
    row?.classList.add('bg-accent')
    return () => row?.classList.remove('bg-accent')
  }, [line, source, block])
  useEffect(() => {
    const el = box.current
    if (!el) return
    const timer = setTimeout(() => {
      results(matches(el, query))
      select(0)
    }, 100)
    return () => clearTimeout(timer)
  }, [query, block, plain])
  useEffect(() => {
    const range = ranges[index]
    if (!range || !box.current?.contains(range.startContainer)) return
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    return () => {
      if (selection?.rangeCount && selection.getRangeAt(0) === range) selection.removeAllRanges()
    }
  }, [ranges, index])
  const content = useMemo(
    () =>
      !block ? null : block.html ? (
        <Word html={block.html} />
      ) : source ? (
        <Source block={block} start={start} color={code && !plain} />
      ) : (
        <div className="page-prose">
          <Markdown skipHtml disallowedElements={['a', 'img', 'input']} unwrapDisallowed remarkPlugins={[gfm]}>
            {block.lines.join('\n')}
          </Markdown>
        </div>
      ),
    [block, source, start, code, plain]
  )
  if (issue)
    return (
      <div className="m-auto p-4 text-small">
        <p role="alert">{messages[issue]}</p>
        <Button variant="secondary" onClick={() => move(1, false, true)}>{t`Riprova`}</Button>
      </div>
    )
  if (!block) return <p role="status" className="m-auto text-small">{t`Lettura in corso…`}</p>
  const count = ranges.length
  return (
    <>
      <div className="flex flex-wrap items-center gap-1 px-3 pb-2 text-small">
        {block.partial && (
          <>
            <Tool
              label={t`Blocco precedente`}
              disabled={start === 1 && !view.history.length}
              run={() => move(view.history.pop() ?? 1, false, true)}
            >
              <ChevronLeft className="size-4" />
            </Tool>
            {start}–{last}
            <Tool label={t`Blocco successivo`} disabled={!block.more} run={() => move(last + 1, true)}>
              <ChevronRight className="size-4" />
            </Tool>
          </>
        )}
        {(code || markdown) && (
          <>
            <Button
              size="sm"
              shape="control"
              variant={plain ? 'ghost' : 'secondary'}
              aria-pressed={!plain}
              onClick={() => change({ plain: false })}
            >
              {code ? t`Codice` : t`Anteprima`}
            </Button>
            <Button
              size="sm"
              shape="control"
              variant={plain ? 'secondary' : 'ghost'}
              aria-pressed={plain}
              onClick={() => change({ plain: true })}
            >
              {code ? t`Testo semplice` : t`Codice Markdown`}
            </Button>
          </>
        )}
        {!!entries?.length && (
          <Select
            className="ml-auto w-36"
            aria-label={markdown ? t`Sezioni` : t`Simboli`}
            value=""
            onChange={(e) => {
              const n = Number(e.target.value)
              if (source) jump(start + n - 1)
              else box.current?.querySelectorAll('h1,h2,h3,h4,h5,h6')[n - 1]?.scrollIntoView()
            }}
          >
            <option value="" disabled>
              {markdown ? t`Sezioni` : t`Simboli`}
            </option>
            {entries.map(({ line, label }, i) => (
              <option key={i} value={line}>
                {label}
              </option>
            ))}
          </Select>
        )}
        {source && (
          <Tool label={t`A capo`} pressed={wrap} run={() => change({ wrap: !wrap })}>
            <WrapText className="size-4" />
          </Tool>
        )}
      </div>
      <Tools
        state={state}
        change={change}
        search={block.partial ? t`Cerca nel blocco…` : t`Cerca nel documento…`}
        status={query ? (count ? index + 1 + ' / ' + count + (count === 10000 ? '+' : '') : t`Nessun risultato.`) : ''}
        find={(step) => {
          if (count) select((index + step + count) % count)
        }}
      />
      <div
        ref={box}
        tabIndex={0}
        style={{ zoom: zoom / 100 }}
        onClick={(e) => {
          const row = (e.target as Element).closest<HTMLElement>('[data-line]')
          if (row) change({ line: Number(row.dataset.line) })
        }}
        onScroll={(e) => {
          view.x = e.currentTarget.scrollLeft
          view.y = e.currentTarget.scrollTop
        }}
        className={
          'min-h-0 flex-1 select-text overflow-auto border-y ' +
          (source
            ? 'py-2 font-mono text-small ' + (wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')
            : 'p-6 break-words [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5 [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2')
        }
      >
        {content}
      </div>
      <div className="flex flex-wrap items-center gap-2 p-2 text-small">
        <span className="mr-auto text-muted-foreground">
          {word
            ? block.partial
              ? t`Word · Solo testo dei paragrafi`
              : t`Word · Impaginazione adattata`
            : kind === 'markdown' && block.partial
              ? t`Markdown · Sorgente a blocchi`
              : extension(file.name).toUpperCase()}
        </span>
        {source && <Jump label={word ? t`Paragrafo` : t`Riga`} value={line} go={jump} />}
      </div>
    </>
  )
}
