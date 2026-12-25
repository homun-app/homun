// Keep offsets in the original UTF-16 text. Inline markup may split a phrase
// across nodes, while block boundaries and non-message elements end the run.
export function findRanges(view: HTMLElement, query: string): Range[] {
  const ranges: Range[] = []
  if (!query.trim()) return ranges
  const literal = query.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = new RegExp(literal.join('\\s+'), 'giu')
  let text = ''
  let parts: { node: Text, start: number }[] = []
  function flush() {
    let i = 0
    for (const match of text.matchAll(pattern)) {
      const end = match.index + match[0].length
      while (parts[i + 1]?.start <= match.index) i++
      const first = parts[i]
      while (parts[i + 1]?.start < end) i++
      const last = parts[i]
      const range = new Range()
      range.setStart(first.node, match.index - first.start)
      range.setEnd(last.node, end - last.start)
      ranges.push(range)
    }
    text = ''
    parts = []
  }
  function visit(node: Node) {
    if (node instanceof Text && node.length) {
      parts.push({ node, start: text.length })
      text += node.data
    }
    if (!(node instanceof Element)) return
    if (node.matches('br,hr,img,video,svg,button,input,textarea,select,script,style,[hidden],[aria-hidden=true],.sr-only') ||
        (getComputedStyle(node).display !== 'contents' && !node.checkVisibility({ visibilityProperty: true }))) {
      flush()
      return
    }
    const block = node.matches('p,li,div,pre,h1,h2,h3,h4,h5,h6,td,th,blockquote,section,tr')
    if (block) flush()
    node.childNodes.forEach(visit)
    if (block) flush()
  }
  for (const message of view.querySelectorAll('[data-chat-text]')) {
    visit(message)
    flush()
  }
  return ranges
}

export function revealMatch(root: HTMLElement, range: Range, offsets: Map<HTMLElement, ScrollToOptions>) {
  // Code and tables can scroll independently of the transcript.
  for (let box = range.startContainer.parentElement; box && box !== root; box = box.parentElement) {
    if (box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight) continue
    const style = getComputedStyle(box)
    const horizontal = box.scrollWidth > box.clientWidth && /auto|scroll/.test(style.overflowX)
    const vertical = box.scrollHeight > box.clientHeight && /auto|scroll/.test(style.overflowY)
    if (!horizontal && !vertical) continue
    if (!offsets.has(box)) offsets.set(box, { left: box.scrollLeft, top: box.scrollTop })
    const rect = range.getBoundingClientRect()
    const frame = box.getBoundingClientRect()
    if (horizontal) {
      box.scrollLeft += rect.left - frame.left - Math.max(0, (box.clientWidth - rect.width) / 2)
    }
    if (vertical) {
      box.scrollTop += rect.top - frame.top - Math.max(0, (box.clientHeight - rect.height) / 2)
    }
  }
  const rect = range.getBoundingClientRect()
  root.scrollTop += rect.top - root.getBoundingClientRect().top - Math.max(0, (root.clientHeight - rect.height) / 2)
}
