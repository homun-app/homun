import { useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { api, useStore } from '../store'
import { ipcErrorMessage } from '../lib/ipc-error'
import { encodeTerminalInput, encodeTerminalResize } from '../../../shared/terminal-frames'
import { PanelButton, PanelStatus } from './ui/side-panel'
import { Text } from './ui/text'

const CONNECT_TIMEOUT_MS = 15_000

const IDLE_CLOSE_CODE = 4002

type Phase = 'idle' | 'opening' | 'connecting' | 'connected' | 'closed' | 'idle-closed' | 'error'

/** It fills the column; the line at its foot says who writes here, or what happened. */
export function ComputerTerminal({ agentId }: { agentId: string }) {
  const { t } = useLingui()
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name) ?? t`Bot`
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

  const again = <PanelButton onClick={() => void open()}>{phase === 'error' ? <Trans>Riprova</Trans> : <Trans>Riapri</Trans>}</PanelButton>
  const over = phase === 'closed' || phase === 'idle-closed'
  return (
    <div className="flex h-full flex-col">
      <div data-testid="computer-terminal" className="dark min-h-0 flex-1 overflow-hidden bg-background px-4 py-3 font-mono text-foreground">
        <div ref={holder} className={over ? 'h-full opacity-50' : 'h-full'} />
      </div>
      <PanelStatus small end={(over || phase === 'error') && again}>
        {phase === 'error' ? <Text as="span" size="small" tone="destructive" role="alert">{error || t`Il terminale non risponde.`}</Text>
          : phase === 'closed' ? <Trans>Sessione chiusa.</Trans>
            : phase === 'idle-closed' ? <Trans>Chiusa perché non la usavi.</Trans>
              : phase === 'connected' ? <Trans>Qui scrivi tu, con gli stessi permessi di {name}.</Trans>
                : <Trans>Mi collego al terminale</Trans>}
      </PanelStatus>
    </div>
  )
}
