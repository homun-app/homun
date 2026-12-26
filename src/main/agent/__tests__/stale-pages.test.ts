import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../llm'
import { makeRoom, STALE_PAGE_NOTE } from '../turn/stale-pages'
import { formatWebBrowserEvidence } from '../../../shared/agent-message'
import { modelCapabilities } from '../llm-pi'
import { parseOllamaShow, setOllamaWindow } from '../live-models'

const page = (url: string, text: string): ChatMessage => ({ role: 'tool', toolCallId: text, content: formatWebBrowserEvidence(url, text + ' ' + 'x'.repeat(4000)) })
const kept = (messages: ChatMessage[]) => messages.map(m => m.content !== STALE_PAGE_NOTE)

describe('makeRoom', () => {
  const messages = () => [
    { role: 'user', content: 'confronta i due siti' } as ChatMessage,
    page('https://uno.example/it', 'z'), page('https://uno.example/it', 'a'), page('https://uno.example/it', 'b'), page('https://uno.example/risultati?s=1', 'da 59,90 €'),
    page('https://due.example/#/cerca?x=1', 'c'), page('https://due.example/#/cerca?x=2', 'd'), page('https://due.example/#/cerca?x=3', 'e'), page('https://due.example/#/risultati', 'f')
  ]

  it('leaves everything while there is room', () => {
    const m = messages()
    expect(makeRoom(m, 1_000_000)).toEqual([])
    expect(kept(m).every(Boolean)).toBe(true)
  })

  it('drops the older views of a page and keeps the results of the first site', () => {
    const m = messages()
    const dropped = makeRoom(m, 10_500)
    expect(kept(m)).toEqual([true, false, false, false, true, false, true, true, true])
    expect(dropped.join()).toContain('xxx')
  })

  it('drops the oldest pages too when that is not enough, never the last three', () => {
    const m = messages()
    makeRoom(m, 10)
    expect(kept(m)).toEqual([true, false, false, false, false, false, true, true, true])
  })

  it('shortens other old results when pages are not the problem, and nothing people wrote', () => {
    const long = 'y'.repeat(9_000)
    const m: ChatMessage[] = [{ role: 'user', content: long }, ...['1', '2', '3', '4'].map((id): ChatMessage => ({ role: 'tool', toolCallId: id, content: long }))]
    makeRoom(m, 10)
    expect(m.map(x => String(x.content).length <= 1_024)).toEqual([false, true, false, false, false])
  })
})

it('uses the window the Ollama model declares, never less than before', () => {
  const p = { id: 'ollama-w', name: 'O', kind: 'ollama', baseUrl: 'http://127.0.0.1:1', enabled: true } as never
  expect(modelCapabilities(p, 'grande').contextWindow).toBe(128_000)
  setOllamaWindow('ollama-w', 'grande', parseOllamaShow({ model_info: { 'gemma4.context_length': 262_144 } }).window)
  setOllamaWindow('ollama-w', 'piccolo', parseOllamaShow({ model_info: { 'x.context_length': 8_192 } }).window)
  expect(modelCapabilities(p, 'grande').contextWindow).toBe(262_144)
  expect(modelCapabilities(p, 'piccolo').contextWindow).toBe(128_000)
})
