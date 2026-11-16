import { capText, MESSAGE_CAP, type ParsedSession, type ParsedText } from './parse'

/**
 * Slice 77a (decisions 812, 813): the search text of a Codex rollout (`CODEX_HOME/sessions/<yyyy>/<mm>/<dd>/rollout-<timestamp>-<thread id>.jsonl`).
 * Best effort and [inferred] (docs/CODEX-FACTS.md, "Rollout text shape"): OpenAI says the format needs its own parser and still changes, so
 * only three things are read and every other line is skipped, never fatal:
 *  - `{ type: 'session_meta', payload: { cwd } }`: the project folder;
 *  - `{ type: 'event_msg', payload: { type: 'user_message', message } }`: a user text;
 *  - `{ type: 'event_msg', payload: { type: 'agent_message', message } }`: an agent text.
 * Pure: no I/O, no database.
 */

const THREAD_ID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
const ROLLOUT_FILE = new RegExp(`^rollout-.+-(${THREAD_ID})(?:\\.v\\d+)?\\.jsonl(?:\\.gz)?$`)
/** A cheap scan so the many lines of tool calls and tokens are never parsed. */
const INTERESTING = /"type"\s*:\s*"(?:session_meta|event_msg)"/

/** The thread id at the end of a rollout file name (also `.v<n>` and `.gz` of an archive copy); null for anything else, `.zst` included (decision 810). */
export function rolloutThreadId(fileName: string): string | null {
  return ROLLOUT_FILE.exec(fileName)?.[1] ?? null
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The incremental form the indexer feeds line by line (the same shape as `TranscriptParser`). */
export class CodexRolloutParser {
  private cwd = ''
  private startedAt = ''
  private endedAt = ''
  private firstPrompt = ''
  private turns = 0
  private texts: ParsedText[] = []
  private firstPromptSeen = false
  private pendingChars = 0

  get pendingTextChars(): number {
    return this.pendingChars
  }

  private seen(at: string): void {
    if (!at) return
    if (!this.startedAt || at < this.startedAt) this.startedAt = at
    if (!this.endedAt || at > this.endedAt) this.endedAt = at
  }

  /** Feed one line. Never throws. Returns true when the line was parsed as a JSON object. */
  push(line: string): boolean {
    if (line.length === 0 || !INTERESTING.test(line)) return false
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      return false
    }
    if (!isObject(value)) return false
    const payload = isObject(value['payload']) ? value['payload'] : undefined
    if (!payload) return true
    const at = str(value['timestamp'])
    if (value['type'] === 'session_meta') {
      this.seen(at)
      const cwd = str(payload['cwd'])
      if (cwd && !this.cwd) this.cwd = cwd
      return true
    }
    if (value['type'] !== 'event_msg') return true
    const kind = payload['type']
    const message = str(payload['message'])
    if ((kind !== 'user_message' && kind !== 'agent_message') || message.length === 0) return true
    this.seen(at)
    const text = capText(message, MESSAGE_CAP)
    this.texts.push({ kind: kind === 'user_message' ? 'user' : 'assistant', text })
    this.pendingChars += text.length
    if (kind === 'user_message') {
      this.turns++
      if (!this.firstPromptSeen) {
        this.firstPromptSeen = true
        this.firstPrompt = message
      }
    }
    return true
  }

  /** Everything seen since the last `take()`; resets the accumulators (the first-prompt memory stays). */
  take(): ParsedSession {
    const out: ParsedSession = {
      sessionId: '', cwd: this.cwd, startedAt: this.startedAt, endedAt: this.endedAt, firstPrompt: this.firstPrompt, customTitle: '', aiTitle: '', model: '',
      turns: this.turns, tools: {}, files: {}, texts: this.texts
    }
    this.cwd = ''
    this.startedAt = ''
    this.endedAt = ''
    this.firstPrompt = ''
    this.turns = 0
    this.texts = []
    this.pendingChars = 0
    return out
  }
}

/** The one-shot form: the cwd of `session_meta` and the user and agent texts of the lines, in order. */
export function rolloutTexts(lines: string[]): { cwd: string | null; entries: Array<{ kind: 'user' | 'assistant'; text: string }> } {
  const parser = new CodexRolloutParser()
  for (const line of lines) parser.push(line)
  const parsed = parser.take()
  return { cwd: parsed.cwd || null, entries: parsed.texts.map((t) => ({ kind: t.kind as 'user' | 'assistant', text: t.text })) }
}
