import type { Root, RootContent } from 'hast'

const rtlScript = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u
type Vote = { first?: 'rtl' | 'ltr'; balance: number }

function letters(text: string): Vote {
  const vote: Vote = { balance: 0 }
  for (const char of text) {
    if (!/\p{Letter}/u.test(char)) continue
    const rtl = rtlScript.test(char)
    vote.first ??= rtl ? 'rtl' : 'ltr'
    vote.balance += rtl ? 1 : -1
  }
  return vote
}

// A short Latin label can precede a longer RTL sentence. Leave ties to the browser.
export function readingDirection(text: string) {
  return rtlScript.test(text) && letters(text).balance > 0 ? 'rtl' : 'auto'
}

// One pass over the rendered text. Never reorder cells or change copied text.
export function orientMarkdown() {
  function visit(node: RootContent): Vote {
    if (node.type === 'text') return letters(node.value)
    const vote: Vote = { balance: 0 }
    if (node.type !== 'element') return vote
    const tag = node.tagName
    if (tag === 'code' || tag === 'pre') {
      node.properties.dir = 'ltr'
      return vote
    }
    for (const child of node.children) {
      const part = visit(child)
      vote.first ??= part.first
      vote.balance += part.balance
    }
    if (tag === 'table') {
      // Numeric headers have no vote, so the first body label decides.
      node.properties.dir = vote.first ?? 'ltr'
    } else if (/^(p|li|h[1-6]|blockquote|td|th)$/.test(tag) && vote.first) {
      node.properties.dir = vote.balance > 0 ? 'rtl' : 'auto'
    }
    return vote
  }
  return (root: Root) => root.children.forEach(visit)
}
