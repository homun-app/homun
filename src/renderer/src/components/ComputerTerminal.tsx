import { useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { api } from '../store'
import { ipcErrorMessage } from '../lib/ipc-error'
import { Button } from './ui/button'
import { Stack } from './ui/stack'
import { Row } from './ui/row'
import { Card } from './ui/card'
import { Notice } from './ui/notice'
import { encodeTerminalInput, encodeTerminalResize } from '../../../shared/terminal-frames'
import { Text } from './ui/text'

const CONNECT_TIMEOUT_MS = 15_000

const IDLE_CLOSE_CODE = 4002

type Phase = 'idle' | 'opening' | 'connecting' | 'connected' | 'closed' | 'idle-closed' | 'error'

export function ComputerTerminal({ agentId, footer }: { agentId: string; footer?: React.ReactNode }) {
  const { t } = useLingui()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const holder = useRef<HTMLDivElement | null>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)
  const ws = useRef<WebSocket | null>(null)
  const opening = useRef(false)
  const phaseRef = useRef<Phase>(phase)
  useEffect(() => { phaseRef.current = phase }, [phase])

  const disconnect = () => {
    try {
      ws.current?.close()
    } catch {
    }
    ws.current = null
  }

  const open = async () => {
    if (opening.current) return
    opening.current = true
    disconnect()
    setError('')
    setPhase('opening')
    if (!term.current && holder.current) {
      const css = getComputedStyle(holder.current)
      const token = (name: string) => css.getPropertyValue(name).trim()
      const fontSize = parseFloat(token('--text-small'))
      const xterm = new Terminal({
        theme: {
          background: token('--background'),
          foreground: token('--foreground'),
          cursor: token('--foreground'),
          selectionBackground: token('--secondary')
        },
        fontFamily: css.fontFamily,
        fontSize,
        lineHeight: parseFloat(token('--text-body--line-height')) / fontSize,
        cursorBlink: true,
        scrollback: 5000,
        convertEol: false
      })
      const addon = new FitAddon()
      xterm.loadAddon(addon)
      xterm.open(holder.current)
      term.current = xterm
      fit.current = addon
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const { url } = await api.terminalOpen(agentId)
      setPhase('connecting')
      const xterm = term.current
      const socket = new WebSocket(url, ['binary'])
      socket.binaryType = 'arraybuffer'
      ws.current = socket
      socket.onopen = () => {
        if (timer) clearTimeout(timer)
        setPhase('connected')
        term.current?.focus()
      }
      socket.onmessage = (e) => {
        const data = e.data
        if (data instanceof ArrayBuffer) term.current?.write(new Uint8Array(data))
        else if (data instanceof Blob) void data.arrayBuffer().then((b) => term.current?.write(new Uint8Array(b)))
      }
      socket.onclose = (e) => {
        if (timer) clearTimeout(timer)
        if (ws.current !== socket) return
        ws.current = null
        const was = phaseRef.current
        if (e.code === IDLE_CLOSE_CODE) setPhase('idle-closed')
        else if (was === 'connected' || was === 'connecting') setPhase('closed')
      }
      socket.onerror = () => {
        if (phaseRef.current === 'connecting') setError(t`Il terminale non risponde.`)
      }
      if (xterm) {
        xterm.onData((data) => {
          if (ws.current === socket && socket.readyState === WebSocket.OPEN) socket.send(encodeTerminalInput(data))
        })
        xterm.onResize(({ cols, rows }) => {
          if (ws.current === socket && socket.readyState === WebSocket.OPEN) socket.send(encodeTerminalResize(cols, rows))
        })
      }
      timer = setTimeout(() => {
        if (ws.current === socket) {
          disconnect()
          setPhase('error')
          setError(t`Il terminale non risponde.`)
        }
      }, CONNECT_TIMEOUT_MS)
    } catch (e) {
      setPhase('error')
      setError(ipcErrorMessage(e))
    } finally {
      opening.current = false
    }
  }

  useEffect(() => {
    void open()
    return () => {
      disconnect()
      term.current?.dispose()
      term.current = null
      fit.current = null
    }
  }, [agentId])

  useEffect(() => {
    const el = holder.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth > 0 && el.offsetHeight > 0) {
        try {
          fit.current?.fit()
        } catch {
        }
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const statusLine = () => {
    switch (phase) {
      case 'opening':
      case 'connecting':
        return <Trans>Connessione al terminale…</Trans>
      case 'closed':
        return <Trans>Sessione chiusa.</Trans>
      case 'idle-closed':
        return <Trans>Sessione chiusa per inattività.</Trans>
      default:
        return null
    }
  }

  const status = statusLine()
  return (
    <Stack gap="none" className="panel-edge h-full gap-3 pb-5">
      <Card soft className="dark min-h-65 flex-1 overflow-hidden rounded-menu bg-background font-mono text-foreground" testId="computer-terminal">
        <div ref={holder} className="h-full" />
      </Card>
      {status && (
        <Row className="justify-between">
          <Text size="small" tone="muted" role="status">{status}</Text>
          {(phase === 'closed' || phase === 'idle-closed') && (
            <Button variant="secondary" size="sm" onClick={() => void open()}><Trans>Riapri</Trans></Button>
          )}
        </Row>
      )}
      {phase === 'error' && (
        <Notice tone="destructive" action={<Button variant="secondary" onClick={() => void open()}><Trans>Riprova</Trans></Button>}>
          {error || t`Errore di connessione.`}
        </Notice>
      )}
      <Text size="small" tone="muted"><Trans>Per chi sa usarlo. Hai gli stessi permessi del bot.</Trans></Text>
      {footer}
    </Stack>
  )
}
