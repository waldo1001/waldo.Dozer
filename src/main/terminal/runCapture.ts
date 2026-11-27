import type { SessionId, TerminalRunOutput } from '../../shared/contracts'

/**
 * Slice 94a (decisions 1089-1099): what one Run click printed, from the write to the prompt that follows it. Pure, memory only; the
 * output is never logged or persisted (decision 100 P9). The end of a command is the pair the init files print just before the prompt:
 * the status OSC (the exit code), then the unchanged prompt marker.
 */

export const RUN_WAIT_MS = 120_000
export const RUN_OUTPUT_CHARS = 20_000
export const RUN_CAPTURE_RAW_CHARS = 200_000
export const STATUS_OSC_PREFIX = '\x1b]6973;claunes-status;'

// eslint-disable-next-line no-control-regex
const END_PAIR = /\x1b\]6973;claunes-status;(\d{1,3})\x07\x1b\]6973;claunes-prompt\x07/
// How far into the tail a line start is looked for after a cut.
const LINE_START_WINDOW = 2_000
// Longer than the longest end pair (status prefix + 3 digits + BEL + prompt marker, 48 chars): a pair split over chunks is still found.
const MAX_PAIR_CHARS = 64

/** B3.2: terminal escapes and control characters out, progress bars reduced to their last state. */
export function stripTerminal(raw: string): string {
  let text = raw
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '') // OSC, ended by BEL or ESC backslash
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '') // CSI
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b[\s\S]/g, '') // any other ESC + one char
    .replace(/\r\n/g, '\n')
  text = text
    .split('\n')
    .map((line) => {
      // A trailing lone CR (cursor to line start, nothing after it yet) does not erase the line.
      const trimmed = line.replace(/\r+$/, '')
      return trimmed.slice(trimmed.lastIndexOf('\r') + 1)
    })
    .join('\n')
  // eslint-disable-next-line no-control-regex
  for (let previous = ''; previous !== text; ) {
    previous = text
    // eslint-disable-next-line no-control-regex
    text = text.replace(/[^\b\n]\x08/g, '')
  }
  // eslint-disable-next-line no-control-regex
  text = text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
  return text.replace(/(?:\n[ \t]*)+$/, '')
}

export class RunCapture {
  readonly command: string
  private raw = ''
  private droppedRawChars = 0
  /** Set when the end pair was found: the raw text before it. */
  private ended: string | undefined

  constructor(command: string) {
    this.command = command
  }

  /** The exit code once the status+prompt pair is found (the first time only), else null. */
  push(chunk: string): number | null {
    if (this.ended !== undefined) return null
    const previousLength = this.raw.length
    this.raw += chunk
    let dropped = 0
    if (this.raw.length > RUN_CAPTURE_RAW_CHARS) {
      dropped = this.raw.length - RUN_CAPTURE_RAW_CHARS
      this.droppedRawChars += dropped
      this.raw = this.raw.slice(dropped)
    }
    // Only the new chunk and a possible pair start before it: not the whole buffer on every chunk.
    const from = Math.max(0, previousLength - dropped - MAX_PAIR_CHARS)
    const match = END_PAIR.exec(this.raw.slice(from))
    if (!match) return null
    this.ended = this.raw.slice(0, from + match.index)
    return Number(match[1])
  }

  result(sessionId: SessionId, end: TerminalRunOutput['end'], exitCode: number | null): TerminalRunOutput {
    const stripped = stripTerminal(this.ended ?? this.raw)
    let output = stripped
    if (stripped.length > RUN_OUTPUT_CHARS) {
      output = stripped.slice(stripped.length - RUN_OUTPUT_CHARS)
      const newline = output.indexOf('\n')
      if (newline >= 0 && newline < LINE_START_WINDOW) output = output.slice(newline + 1)
    }
    return {
      sessionId,
      command: this.command,
      end,
      exitCode: end === 'ended' ? exitCode : null,
      output,
      cutChars: this.droppedRawChars + (stripped.length - output.length),
      cutKnown: this.droppedRawChars === 0
    }
  }
}
