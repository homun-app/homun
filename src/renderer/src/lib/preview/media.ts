import type { PDFDocumentProxy } from 'unpdf/pdfjs'
import { MiB } from '../../../../shared/sheets/model'

export type Media = { pdf: PDFDocumentProxy } | { image: ImageBitmap }

export async function openMedia(file: File, pdf: boolean, signal: AbortSignal, failed: () => void): Promise<Media> {
  if (!pdf) {
    // Decode raster bytes only. No document, SVG or URL navigation.
    const image = await createImageBitmap(
      file,
      file.size > 20 * MiB ? { resizeWidth: 1800, resizeQuality: 'medium' } : {}
    )
    if (signal.aborted || (image.height > 10000 && file.size > 20 * MiB)) {
      image.close()
      throw new Error()
    }
    signal.addEventListener('abort', () => image.close(), { once: true })
    return { image }
  }
  const lib = await import('unpdf/pdfjs')
  signal.throwIfAborted()
  const pending = new Set<FileReader>()
  const range = new lib.PDFDataRangeTransport(file.size, new Uint8Array())
  range.abort = () => {
    for (const reader of pending) reader.abort()
    pending.clear()
  }
  range.requestDataRange = (start, end) => {
    if (signal.aborted) return
    const reader = new FileReader()
    pending.add(reader)
    reader.onloadend = () => pending.delete(reader)
    reader.onerror = failed
    reader.onload = () => {
      if (signal.aborted) return
      const bytes = reader.result as ArrayBuffer
      if (bytes.byteLength !== end - start) return failed()
      range.onDataRange(start, new Uint8Array(bytes))
    }
    reader.readAsArrayBuffer(file.slice(start, end))
  }
  const task = lib.getDocument({
    range,
    rangeChunkSize: 32768,
    disableAutoFetch: true,
    disableStream: true,
    enableXfa: false,
    useWasm: false,
    maxImageSize: 48000000,
    verbosity: 0
  })
  signal.addEventListener(
    'abort',
    () => {
      range.abort()
      void task.destroy().catch(() => {})
    },
    { once: true }
  )
  return { pdf: await task.promise }
}

export async function findPage(pdf: PDFDocumentProxy, page: number, query: string, step: number, signal: AbortSignal) {
  const term = query.trim().replace(/\s+/g, ' ').toLowerCase()
  for (let i = 0; i < pdf.numPages; i++) {
    signal.throwIfAborted()
    const n = ((page - 1 + step + i * (step || 1) + pdf.numPages) % pdf.numPages) + 1
    const current = await pdf.getPage(n)
    try {
      const content = await current.getTextContent()
      if (
        content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .toLowerCase()
          .includes(term)
      )
        return n
    } finally {
      if (n !== page) current.cleanup()
    }
  }
}

export function paint(
  media: Media,
  pageNumber: number,
  zoom: number,
  turn: number,
  box: HTMLElement,
  name: string,
  fail: () => void
) {
  let stopped = false,
    job: import('unpdf/pdfjs').RenderTask | undefined
  async function draw() {
    const page = 'pdf' in media ? await media.pdf.getPage(pageNumber) : undefined
    if (stopped) return
    const rotation = (turn + (page?.rotate ?? 0)) % 360
    const image = 'image' in media ? media.image : undefined
    const { width: w, height: h } = page
      ? page.getViewport({ scale: 1, rotation })
      : rotation % 180
        ? { width: image!.height, height: image!.width }
        : image!
    const scale =
      (Math.min(Math.max(100, box.clientWidth - 40) / w, page ? Infinity : Math.max(100, box.clientHeight - 40) / h) *
        zoom) /
      100
    const px = Math.min(scale * devicePixelRatio, Math.sqrt(15000000 / (w * h)), 12000 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-label', name)
    canvas.width = Math.ceil(w * px)
    canvas.height = Math.ceil(h * px)
    canvas.style.width = w * scale + 'px'
    canvas.style.height = h * scale + 'px'
    canvas.className = 'mx-auto'
    if (page) {
      job = page.render({ canvas, viewport: page.getViewport({ scale: px, rotation }) })
      try {
        await job.promise
      } finally {
        page.cleanup()
      }
    } else if (image) {
      const ctx = canvas.getContext('2d')!
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.scale(px, px)
      ctx.drawImage(image, -image.width / 2, -image.height / 2)
    }
    if (!stopped) box.replaceChildren(canvas)
  }
  void draw().catch(() => {
    if (!stopped) fail()
  })
  return () => {
    stopped = true
    job?.cancel()
  }
}
