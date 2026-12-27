import './render-helper-install'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { setupI18n, type Messages } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { expect, it } from 'vitest'
import { messages as en } from '../locales/en/messages.mjs'
import { messages as itMessages } from '../locales/it/messages.mjs'
import { LocalDownloadControls } from '../components/GuideModelStep'

it.each([
  ['it', itMessages, 'Download in pausa', 'Riprendi', 'Riprova', 'Controlla la connessione'],
  ['en', en, 'Download paused', 'Resume', 'Retry', 'Check your internet connection']
] as const)('shows how to continue an interrupted download in %s', (locale, messages, paused, resume, retry, help) => {
  const i18n = setupI18n({ locale, messages: { [locale]: messages as unknown as Messages } })
  const render = (state: 'paused' | 'error', pct: number) => renderToStaticMarkup(
    createElement(I18nProvider, { i18n }, createElement(LocalDownloadControls, {
      state, pct, sizeGb: 2.5, installError: null, onInstall() {}, onCancel() {}
    }))
  )
  expect(render('paused', 40)).toContain(`${paused}, 40%`)
  expect(render('paused', 40)).toContain(resume)
  expect(render('error', 40)).toContain(resume)
  expect(render('error', 0)).toContain(retry)
  expect(render('error', 0)).toContain(help)
})
