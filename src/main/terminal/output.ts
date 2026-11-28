/** Output side of one shell (slice 24a, B5): the newest output for a re-attach, the prompt marker and the bracketed-paste mode. Pure. */

export const TERMINAL_BUFFER_CHARS = 524288
/** OSC 6973, printed by the Claunes init files before every prompt (B4.5). xterm ignores unknown OSC. */
export const PROMPT_MARKER = '\x1b]6973;claunes-prompt\x07'

const BRACKETED_ON = '\x1b[?2004h'
const BRACKETED_OFF = '\x1b[?2004l'
/** Enough to hold a marker or a mode switch split across two chunks. */
const TAIL_CHARS = 32
const NEWLINE_HUNT_CHARS = 4096

export interface OutputTimers {
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void
}

const countOf = (text: string, needle: string): number => text.split(needle).length - 1

export class OutputTracker {
  private buffer = ''
  private seq = 0
  private tail = ''
  private prompt = false
  private markers = 0
  private bracketed = false
  private readonly waiters = new Set<(seen: boolean) => void>()

  constructor(private readonly timers: OutputTimers = {}) {}

  push(chunk: string): void {
    this.seq += 1
    this.buffer += chunk
    if (this.buffer.length > TERMINAL_BUFFER_CHARS) {
      this.buffer = this.buffer.slice(this.buffer.length - TERMINAL_BUFFER_CHARS)
      const newline = this.buffer.slice(0, NEWLINE_HUNT_CHARS).indexOf('\n')
      if (newline !== -1) this.buffer = this.buffer.slice(newline + 1)
    }
    const scan = this.tail + chunk
    // Slice 116 (B4): markers that END in this chunk (one wholly inside the old tail was counted already).
    this.markers += countOf(scan, PROMPT_MARKER) - countOf(this.tail, PROMPT_MARKER)
    if (scan.includes(PROMPT_MARKER)) {
      this.prompt = true
      for (const wake of [...this.waiters]) wake(true)
    }
    const on = scan.lastIndexOf(BRACKETED_ON)
    const off = scan.lastIndexOf(BRACKETED_OFF)
    if (on !== -1 || off !== -1) this.bracketed = on > off
    this.tail = scan.slice(-TAIL_CHARS)
  }

  snapshot(): { buffer: string; seq: number } {
    return { buffer: this.buffer, seq: this.seq }
  }

  get bracketedPaste(): boolean {
    return this.bracketed
  }

  /** Slice 116 (B4): how many prompt markers have been seen in all. */
  get promptCount(): number {
    return this.markers
  }

  get promptSeen(): boolean {
    return this.prompt
  }

  /** The shell is gone: every waiting `waitForPrompt` settles with false now instead of at its timeout. */
  release(): void {
    for (const wake of [...this.waiters]) wake(false)
  }

  /** Resolves true on the first marker after the call (or one already seen), false after `timeoutMs`. */
  waitForPrompt(timeoutMs: number): Promise<boolean> {
    if (this.prompt) return Promise.resolve(true)
    return new Promise((resolve) => {
      const set = this.timers.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
      const clear = this.timers.clearTimer ?? ((handle: ReturnType<typeof setTimeout>) => clearTimeout(handle))
      const finish = (seen: boolean): void => {
        this.waiters.delete(finish)
        clear(timer)
        resolve(seen)
      }
      const timer = set(() => finish(false), timeoutMs)
      this.waiters.add(finish)
    })
  }
}
