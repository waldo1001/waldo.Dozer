import { spawn as nodeSpawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { assertCodexScrubbed } from './env'
import type { RpcTransport } from './rpc'
import { codexServerArgs } from './startArgs'

/** `stop()`: close stdin, wait this long, SIGTERM, wait again, SIGKILL. */
export const STOP_GRACE_MS = 3000

/** A picture arrives inline as base64, so a line may be large; past this the transport closes with `line too long`. */
const MAX_LINE_BYTES = 64 * 1024 * 1024

/**
 * UTF-8 lines from stdout chunks: split on `\n`, one trailing `\r` removed, empty lines dropped. A multi-byte character split
 * over two chunks stays whole. Once a line would exceed `maxBytes` the splitter is overflowed and yields nothing more.
 */
export function createLineSplitter(
  onLine: (line: string) => void,
  maxBytes: number = MAX_LINE_BYTES
): { push(chunk: Buffer | string): void; overflowed(): boolean } {
  const decoder = new StringDecoder('utf8')
  let parts: string[] = []
  let bytes = 0
  let overflow = false

  const append = (piece: string): void => {
    bytes += Buffer.byteLength(piece)
    parts.push(piece)
    if (bytes > maxBytes) overflow = true
  }

  const finishLine = (): void => {
    let line = parts.join('')
    parts = []
    bytes = 0
    if (line.endsWith('\r')) line = line.slice(0, -1)
    if (line !== '') onLine(line)
  }

  return {
    push(chunk) {
      if (overflow) return
      const text = typeof chunk === 'string' ? chunk : decoder.write(chunk)
      let start = 0
      for (;;) {
        const index = text.indexOf('\n', start)
        if (index === -1) break
        append(text.slice(start, index))
        if (overflow) return
        finishLine()
        start = index + 1
      }
      append(text.slice(start))
      if (overflow) {
        parts = []
        bytes = 0
      }
    },
    overflowed: () => overflow
  }
}

export interface CodexServer {
  transport: RpcTransport
  pid: number | undefined
  onStderr(listener: (text: string) => void): void
  stop(): Promise<void>
}

/**
 * Starts `codex app-server` (decision 5: one process per session). `env` must come from `buildCodexEnv`; it is checked again
 * here, before anything is spawned.
 */
export function startCodexServer(input: {
  binary: string
  env: Record<string, string>
  cwd: string
  args?: string[]
  spawn?: typeof nodeSpawn
  /**
   * Signals the whole process group of the server (decision 703). Default: `process.kill(-pid, signal)` when the real `spawn` is used, nothing
   * when a test passes its own `spawn` (a fake pid must never reach a real group).
   */
  killGroup?: (pid: number, signal: NodeJS.Signals) => void
}): CodexServer {
  const env = assertCodexScrubbed(input.env)
  const spawn = input.spawn ?? nodeSpawn
  // Decision 703: the server leads its own process group, so the commands it starts (its children, and theirs) can be ended with it. Without
  // this a command Codex started outlived `stop()`: stdin closed, the server exited, `sleep 30` ran on.
  const child = spawn(input.binary, input.args ?? codexServerArgs(), { env, cwd: input.cwd, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
  const killGroup =
    input.killGroup ??
    (input.spawn
      ? (): void => undefined
      : (pid: number, signal: NodeJS.Signals): void => {
          try {
            process.kill(-pid, signal)
          } catch {
            // the group is already gone
          }
        })
  /** Whatever the server left running in its group goes with it. Called once the server has exited, and for the escalation signals. */
  const endGroup = (signal: NodeJS.Signals): void => {
    if (child.pid !== undefined) killGroup(child.pid, signal)
  }

  const lineListeners: Array<(line: string) => void> = []
  const closeListeners: Array<(reason: string) => void> = []
  const stderrListeners: Array<(text: string) => void> = []
  let closedReason: string | undefined
  let exited = false
  let stopPromise: Promise<void> | undefined
  let resolveExit: () => void = () => undefined
  const exitPromise = new Promise<void>((resolve) => {
    resolveExit = resolve
  })

  const closeTransport = (reason: string): void => {
    if (closedReason !== undefined) return
    closedReason = reason
    for (const listener of [...closeListeners]) listener(reason)
  }

  const stop = (): Promise<void> => {
    if (stopPromise) return stopPromise
    stopPromise = new Promise<void>((resolve) => {
      if (exited) return resolve()
      void exitPromise.then(resolve)
      try {
        child.stdin?.end()
      } catch {
        // a pipe that closed first
      }
      const terminate = setTimeout(() => {
        if (exited) return
        child.kill('SIGTERM')
        endGroup('SIGTERM')
        const kill = setTimeout(() => {
          if (!exited) {
            child.kill('SIGKILL')
            endGroup('SIGKILL')
          }
        }, STOP_GRACE_MS)
        void exitPromise.then(() => clearTimeout(kill))
      }, STOP_GRACE_MS)
      void exitPromise.then(() => clearTimeout(terminate))
    })
    return stopPromise
  }

  const splitter = createLineSplitter((line) => {
    for (const listener of [...lineListeners]) listener(line)
  })
  child.stdout?.on('data', (chunk: Buffer | string) => {
    splitter.push(chunk)
    if (splitter.overflowed()) {
      closeTransport('line too long')
      void stop()
    }
  })
  child.stderr?.on('data', (chunk: Buffer | string) => {
    const text = chunk.toString()
    for (const listener of [...stderrListeners]) listener(text)
  })
  child.stdin?.on('error', () => undefined)
  child.on('error', (error: Error) => {
    exited = true
    resolveExit()
    closeTransport(`spawn failed: ${error.message}`)
  })
  child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
    exited = true
    endGroup('SIGKILL') // a command the server started and left behind
    resolveExit()
    closeTransport(signal ? `signal ${signal}` : `exit ${code}`)
  })

  return {
    pid: child.pid,
    transport: {
      write(line) {
        if (closedReason !== undefined || !child.stdin) return
        try {
          child.stdin.write(line + '\n')
        } catch {
          // a pipe that closed first: the exit event closes the transport
        }
      },
      onLine: (listener) => void lineListeners.push(listener),
      onClose: (listener) => void closeListeners.push(listener),
      close: () => void stop()
    },
    onStderr: (listener) => void stderrListeners.push(listener),
    stop
  }
}
