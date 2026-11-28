import { useCallback, useEffect, useRef, useState } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import type { ClaunesEvents, SessionId, TerminalSnapshot } from '../../../shared/contracts'
import { api } from '../lib/api'
import { isWindowsRenderer } from '../lib/platformKeys'
import { terminalTheme } from '../../../shared/themes'
import { currentPalette, onThemeChange } from '../theme/runtime'
import { createAttachGuard, decideData, exitOfSnapshot, exitText } from './attachState'
import './terminal.css'

export interface TerminalViewProps {
  sessionId: SessionId
  /** Folder of the session; its basename is shown in the toolbar. */
  folderName: string
  folderPath: string
  /** B9.2: the line after a Run that did not go through; cleared by the next Run or by its x. */
  notice: string | null
  onDismissNotice: () => void
}

type DataEvent = ClaunesEvents['terminal:data']
type ExitEvent = ClaunesEvents['terminal:exit']

export interface TerminalKey {
  key: string
  code: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  /** The DOM event type; the copy happens on keydown only (xterm asks for keyup too). */
  type?: string
}

/**
 * Slice 119a (B3, P3): true when xterm keeps the key (the shell gets it), false when the app gets it, 'copy' for Ctrl+C on a selection.
 * Mac: every Cmd key goes to the app (B9.4). Windows: only the app-only Ctrl combos do.
 */
export function terminalKeyGoesToShell(e: TerminalKey, hasSelection: boolean, windows: boolean): boolean | 'copy' {
  if (!windows) return !e.metaKey
  if (!e.ctrlKey || e.metaKey || e.altKey) return true
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (!e.shiftKey) {
    if (/^[1-9]$/.test(key) || key === 'Tab' || key === '\\') return false
    if (key === 'v') return false
    if (key === 'c' && hasSelection) return e.type === undefined || e.type === 'keydown' ? 'copy' : false
    return true
  }
  if (key === 'Tab' || key === 'n' || key === 'b' || key === 'd') return false
  if (key === '[' || key === '{' || key === ']' || key === '}' || e.code === 'BracketLeft' || e.code === 'BracketRight') return false
  return true
}

/** The part of xterm's Terminal the key handler uses. */
export interface KeyTerm {
  hasSelection(): boolean
  getSelection(): string
  clearSelection(): void
}

/**
 * Slice 119a (fix 1): the handler attached to xterm. xterm returns early without cancelling some Ctrl keys (Ctrl+., Ctrl+Alt+arrows as AltGr),
 * so such a keydown would bubble to the window shortcut listeners. On Windows a Ctrl keydown that stays with the shell therefore stops
 * propagating (no preventDefault: xterm still handles the key, and AltGr characters are still typed). The Mac handler never touches the event.
 */
export function terminalKeyHandler(term: KeyTerm, windows: boolean, writeClipboard: (text: string) => void): (e: KeyboardEvent) => boolean {
  return (e) => {
    const verdict = terminalKeyGoesToShell(e, term.hasSelection(), windows)
    if (verdict === 'copy') {
      writeClipboard(term.getSelection())
      term.clearSelection()
      return false
    }
    if (windows && verdict && e.ctrlKey && !e.metaKey && e.type === 'keydown') e.stopPropagation()
    return verdict
  }
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/**
 * The Terminal tab (slice 24b, B9.3-B9.7): an xterm.js view on the session's shell, which lives in the main process and keeps running
 * when this view unmounts. Subscribes to the events first, then attaches, so no output falls in the gap.
 */
export function TerminalView({ sessionId, folderName, folderPath, notice, onDismissNotice }: TerminalViewProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const reattachRef = useRef<(() => void) | null>(null)
  const [shell, setShell] = useState<string | null>(null)
  const [exited, setExited] = useState<{ exitCode: number | null; signal: number | null } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null) // B9.6: the confirmation text while a command runs
  const [restartError, setRestartError] = useState<string | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const term = new Terminal({
      scrollback: 5000,
      fontFamily: currentPalette().fontMono,
      fontSize: 12,
      cursorBlink: true,
      macOptionIsMeta: false,
      theme: terminalTheme(currentPalette())
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)
    termRef.current = term
    // B9.4: every Cmd-combination bubbles to the app (switcher, Cmd+\, Edit-menu copy and paste).
    // Slice 119a (B3, P3): on Windows only the app-only Ctrl combos go to the app; Ctrl+C copies a selection.
    term.attachCustomKeyEventHandler(terminalKeyHandler(term, isWindowsRenderer(), (text) => void navigator.clipboard.writeText(text).catch(() => undefined)))

    let disposed = false
    let snapshot: TerminalSnapshot | null = null
    let queued: DataEvent[] = []
    let queuedExit: ExitEvent | null = null

    const sendSize = (): void => {
      void api.terminal.resize(sessionId, term.cols, term.rows).catch(() => undefined)
    }
    const doFit = (): void => {
      try {
        fit.fit()
      } catch {
        // the host has no size yet (hidden): fit again at the next resize
      }
    }

    const apply = (event: DataEvent): void => {
      const decision = decideData(snapshot, event)
      if (decision === 'queue') queued.push(event)
      else if (decision === 'write') {
        term.write(event.data)
        if (snapshot) snapshot = { ...snapshot, seq: event.seq }
      } else if (decision === 'reattach') void attach()
    }
    const applyExit = (event: ExitEvent): void => {
      if (snapshot === null) queuedExit = event
      else if (event.generation === snapshot.generation) setExited({ exitCode: event.exitCode, signal: event.signal })
    }
    const offData = api.on('terminal:data', (event) => {
      if (event.sessionId === sessionId && !disposed) apply(event)
    })
    const offExit = api.on('terminal:exit', (event) => {
      if (event.sessionId === sessionId && !disposed) applyExit(event)
    })

    // An attach that is already in flight answers a second request too: the events of a newer generation queue up behind it and
    // trigger one more attach when it is done (decideData), so a Restart never starts two overlapping attaches.
    const guard = createAttachGuard()
    const attach = async (): Promise<void> => {
      if (!guard.tryBegin()) return
      snapshot = null
      queued = []
      queuedExit = null
      try {
        const result = await api.terminal.attach(sessionId)
        if (disposed) return
        guard.end()
        term.reset()
        term.write(result.buffer)
        snapshot = result
        setShell(result.shell)
        setFailure(null)
        setExited(exitOfSnapshot(result))
        const pending = queued
        const pendingExit = queuedExit
        queued = []
        queuedExit = null
        for (const event of pending) apply(event)
        if (pendingExit) applyExit(pendingExit)
      } catch (e) {
        guard.end()
        if (!disposed) setFailure(message(e))
      }
    }
    reattachRef.current = () => void attach()

    const inputSub = term.onData((data) => void api.terminal.input(sessionId, data).catch(() => undefined))
    doFit()
    sendSize()
    void attach()

    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        doFit()
        sendSize()
      }, 100)
    })
    observer.observe(host)
    // Slice 37 B10: a theme change updates the colours and the font live; the font changes the cell size, so refit.
    const offTheme = onThemeChange((palette) => {
      term.options.theme = terminalTheme(palette)
      term.options.fontFamily = palette.fontMono
      doFit()
      sendSize()
    })

    return () => {
      disposed = true
      offTheme()
      if (timer) clearTimeout(timer)
      observer.disconnect()
      offData()
      offExit()
      inputSub.dispose()
      term.dispose()
      termRef.current = null
      reattachRef.current = null
    }
  }, [sessionId])

  const restart = useCallback(async (): Promise<void> => {
    setBusy(null)
    setRestartError(null)
    try {
      await api.terminal.restart(sessionId)
      reattachRef.current?.() // a fresh snapshot (empty buffer, generation + 1) resets the view
    } catch (e) {
      setRestartError(message(e))
    }
  }, [sessionId])

  // B9.6: busy comes from the snapshot's busyProcess, refreshed by attach (no extra API).
  const askRestart = useCallback(async (): Promise<void> => {
    setRestartError(null)
    try {
      const fresh = await api.terminal.attach(sessionId)
      if (fresh.state === 'running' && fresh.busyProcess !== null) setBusy(fresh.busyProcess)
      else await restart()
    } catch (e) {
      setRestartError(message(e))
    }
  }, [sessionId, restart])

  return (
    <div className="term">
      <div className="term-toolbar">
        <span className="term-where" title={folderPath}>
          {shell ?? 'shell'} · {folderName}
        </span>
        <span className="term-spacer" />
        <button className="ov-button term-restart" onClick={() => void askRestart()}>
          Restart
        </button>
      </div>
      {notice && (
        <div className="term-notice" role="status">
          <span>{notice}</span>
          <button className="term-x" aria-label="Dismiss" onClick={onDismissNotice}>
            ×
          </button>
        </div>
      )}
      {busy !== null && (
        <div className="term-confirm" role="alert">
          <span>A command is running ({busy}). Restarting ends it.</span>
          <button className="ov-button" onClick={() => void restart()}>
            Restart anyway
          </button>
          <button className="ov-button" onClick={() => setBusy(null)}>
            Cancel
          </button>
        </div>
      )}
      {restartError && (
        <div className="term-notice" role="alert">
          <span>{restartError}</span>
          <button className="term-x" aria-label="Dismiss" onClick={() => setRestartError(null)}>
            ×
          </button>
        </div>
      )}
      <div className="term-body">
        <div className="term-host" ref={hostRef} />
        {failure && <div className="term-failure">{failure}</div>}
        {exited && (
          <div className="term-exited" role="status">
            <span>{exitText(exited.exitCode, exited.signal)}</span>
            <button className="ov-button" onClick={() => void restart()}>
              Restart shell
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
