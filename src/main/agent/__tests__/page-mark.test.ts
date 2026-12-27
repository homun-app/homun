// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { PAGE_MARK_FN } from '../browser'

const mark = (id = 'pay'): string => (0, eval)(`(${PAGE_MARK_FN})`)(document.getElementById(id)) as string
beforeEach(() => {
  document.body.innerHTML = '<p id="total">20 €</p><input id="mail" value="a@b.it"><input id="opt" type="checkbox"><button id="pay">Paga</button>'
  // jsdom has no layout: what matters here is that the text counts
  Object.defineProperty(document.body, 'innerText', { configurable: true, get: () => document.body.textContent })
})

it('is the same for the same page, and changes with a price, a field, a choice or the button', () => {
  const before = mark()
  expect(mark()).toBe(before)
  const change = (fn: () => void) => { fn(); const now = mark(); expect(now).not.toBe(before); return now }
  const price = change(() => { document.getElementById('total')!.textContent = '35 €' })
  document.getElementById('total')!.textContent = '20 €'
  expect(mark()).toBe(before)
  const field = change(() => { (document.getElementById('mail') as HTMLInputElement).value = 'c@d.it' })
  const choice = change(() => { (document.getElementById('opt') as HTMLInputElement).checked = true })
  const button = change(() => { (document.getElementById('pay') as HTMLButtonElement).disabled = true })
  expect(new Set([price, field, choice, button]).size).toBe(4)
})

it('says nothing of what is written on the page', () => {
  expect(mark()).toMatch(/^\d+:\d+:\d+$/)
})
