import { beforeEach, expect, it } from 'vitest'
import { PAGE_MARK_FN } from '../browser'

// The function runs inside the page: here it gets a page made of what it reads
const page = () => ({
  total: '20 €',
  mail: { type: 'text', value: 'a@b.it', checked: false },
  opt: { type: 'checkbox', value: 'on', checked: false },
  pay: { textContent: 'Paga', value: '', disabled: false, getAttribute: () => null }
})
let p: ReturnType<typeof page>
beforeEach(() => { p = page() })

const mark = (): string => new Function('document', 'location', 'scrollX', 'scrollY', `return (${PAGE_MARK_FN})`)(
  { querySelectorAll: () => [p.mail, p.opt], body: { innerText: p.total } }, { href: 'https://shop.example/pay' }, 0, 0
)(p.pay)

it('is the same for the same page, and changes with a price, a field, a choice or the button', () => {
  const before = mark()
  expect(mark()).toBe(before)
  const change = (fn: () => void) => { p = page(); fn(); return mark() }
  const marks = [
    change(() => { p.total = '35 €' }),
    change(() => { p.mail.value = 'c@d.it' }),
    change(() => { p.opt.checked = true }),
    change(() => { p.pay.disabled = true })
  ]
  expect(new Set([before, ...marks]).size).toBe(5)
  p = page()
  expect(mark()).toBe(before)
})

it('says nothing of what is written on the page', () => {
  expect(mark()).toMatch(/^\d+:\d+:\d+$/)
})
