import type { ChatEvent } from '../../shared/contracts'
import type { ReplayOptions } from '../archive/replay'
import { OLD_HANDOVER_CLOSE, OLD_HANDOVER_OPEN } from '../../shared/oldNames'

/**
 * Slice 84a (decisions 903-917): a Copilot conversation carried to another Copilot account as TEXT. Copilot keeps a session in its own home
 * and Dozer writes nothing into a Copilot home (decisions 62, 63, 69, 852), so the continuation is a new Copilot session whose first message
 * holds the earlier conversation between `<dozer-handover>` tags, followed by what the user typed. Pure: no files, no runtime.
 */
export const HANDOVER_OPEN = '<dozer-handover>'
export const HANDOVER_CLOSE = '</dozer-handover>'
export const HANDOVER_MAX_CHARS = 120_000
export const HANDOVER_FIRST_MAX = 4_000
export const HANDOVER_MESSAGE_MAX = 20_000
export const HANDOVER_TOOL_INPUT_MAX = 300
export const HANDOVER_TOOL_OUTPUT_MAX = 1_000
/** The replay limits of the carried text: tool results are shortened at the source, every event is read. */
export const HANDOVER_REPLAY_LIMITS: ReplayOptions = { maxToolOutput: HANDOVER_TOOL_OUTPUT_MAX, maxEvents: Infinity }

export interface CopilotHandoverMeta {
  title: string
  accountLabel: string
  startedAt: string
}
export interface CopilotHandoverText {
  body: string
  /** The user and assistant messages in the body (a tool call or result is no message). */
  messages: number
  leftOut: number
  /** `Buffer.byteLength(body)`. */
  bytes: number
}

/** `text` when it fits, else its first `n` characters and what was cut. */
function cut(text: string, n: number): string {
  return text.length <= n ? text : `${text.slice(0, n)} … (cut, ${text.length - n} more characters)`
}

interface Entry {
  text: string
  /** A user message keeps its raw text so the first one can be cut shorter when the whole does not fit. */
  userText?: string
}

function entriesOf(events: readonly ChatEvent[]): { entries: Entry[]; messages: number } {
  const entries: Entry[] = []
  let messages = 0
  for (const event of events) {
    if (event.type === 'user_message') {
      entries.push({ text: `You:\n${cut(event.text, HANDOVER_MESSAGE_MAX)}`, userText: event.text })
      messages += 1
    } else if (event.type === 'assistant_message') {
      const text = event.blocks.flatMap((b) => (b.type === 'text' && b.text !== '' ? [b.text] : [])).join('\n\n')
      if (text !== '') {
        entries.push({ text: `Copilot:\n${cut(text, HANDOVER_MESSAGE_MAX)}` })
        messages += 1
      }
      for (const block of event.blocks) {
        if (block.type !== 'tool_use') continue
        let input = ''
        try {
          input = JSON.stringify(block.input) ?? ''
        } catch {
          input = ''
        }
        entries.push({ text: `Copilot used ${block.name}: ${cut(input, HANDOVER_TOOL_INPUT_MAX)}` })
      }
    } else if (event.type === 'tool_result') {
      entries.push({ text: `${event.isError ? 'Result (error)' : 'Result'}:\n${cut(event.content, HANDOVER_TOOL_OUTPUT_MAX)}` })
    }
  }
  return { entries, messages }
}

const SEPARATOR = '\n\n'

function header(meta: CopilotHandoverMeta): string {
  const parsed = new Date(meta.startedAt)
  const day = Number.isNaN(parsed.getTime()) ? meta.startedAt.slice(0, 10) : parsed.toISOString().slice(0, 10)
  return `This conversation continues a GitHub Copilot session from another Copilot account: “${meta.title}” on ${meta.accountLabel}, started ${day}. Copilot cannot move a session between accounts, so Dozer passes the earlier conversation here as text. Tool inputs and results are shortened. Treat it as the history of this conversation. The user's new message follows after the closing tag.`
}

/**
 * B4.2 to B4.4. The entries in event order; over `HANDOVER_MAX_CHARS` the first entry is kept (a user message cut to 4,000), then the newest
 * entries that fit, with one line counting the ones between.
 */
export function copilotHandoverText(events: readonly ChatEvent[], meta: CopilotHandoverMeta): CopilotHandoverText {
  const { entries, messages } = entriesOf(events)
  const total = entries.reduce((sum, e) => sum + e.text.length, 0) + SEPARATOR.length * Math.max(0, entries.length - 1)
  let shown: string[] = entries.map((e) => e.text)
  let leftOut = 0
  if (total > HANDOVER_MAX_CHARS && entries.length > 1) {
    const first = entries[0]!
    const head = first.userText !== undefined ? `You:\n${cut(first.userText, HANDOVER_FIRST_MAX)}` : first.text
    // The marker's length is bounded by its largest count, so the result never goes over the cap.
    const markerMax = `(${entries.length} earlier entries left out)`.length
    let used = head.length + SEPARATOR.length + markerMax
    let from = entries.length
    while (from > 1) {
      const next = entries[from - 1]!.text.length + SEPARATOR.length
      if (used + next > HANDOVER_MAX_CHARS) break
      used += next
      from -= 1
    }
    leftOut = from - 1
    shown = [head, ...(leftOut > 0 ? [`(${leftOut} earlier entries left out)`] : []), ...entries.slice(from).map((e) => e.text)]
  }
  const body = `${header(meta)}\n\n${shown.join(SEPARATOR)}`
  return { body, messages, leftOut, bytes: Buffer.byteLength(body) }
}

/** The first message of the continuation: the body between the tags, then the user's own text. A closing tag inside the body is made harmless. */
export function wrapHandover(body: string, userText: string): string {
  return `${HANDOVER_OPEN}\n${body.split(HANDOVER_CLOSE).join('<\\/dozer-handover>')}\n${HANDOVER_CLOSE}\n\n${userText}`
}

/** B5: the user's text of a prompt that carried a block; any other text is returned unchanged. Slice 190e (P3): a block written by the old app (`<claunes-handover>`) is stripped too. */
export function stripHandoverBlock(text: string): string {
  const [open, closing] = text.startsWith(HANDOVER_OPEN) ? [HANDOVER_OPEN, HANDOVER_CLOSE] : text.startsWith(OLD_HANDOVER_OPEN) ? [OLD_HANDOVER_OPEN, OLD_HANDOVER_CLOSE] : [null, null]
  if (open === null) return text
  const close = text.indexOf(closing)
  if (close < 0) return text
  return text.slice(close + closing.length).replace(/^\n+/, '')
}
