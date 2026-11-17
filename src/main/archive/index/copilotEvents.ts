import { stripHandoverBlock } from '../../handover/copilot'
import { capText, MESSAGE_CAP, TOOL_INPUT_CAP, TOOL_OUTPUT_CAP, type ParsedSession, type ParsedText } from './parse'

/**
 * Slice 80a (P5): the search text of a Copilot session, `<home>/session-state/<id>/events.jsonl`.
 * [inferred] (docs/COPILOT-FACTS.md): each line is one persisted event `{ id, parentId, timestamp, type, data, ephemeral?, checkpoint? }`; no file of
 * the SDK documents the file's line format, so every line that is not recognised is skipped, never fatal. Read:
 *  - `session.start` (start time, cwd, model), `session.context_changed` (cwd);
 *  - `user.message` and `assistant.message` (texts; a user message whose `source` is not `user` is a hidden skill or agent prompt: skipped);
 *  - `tool.execution_start` (tool name, arguments) and `tool.execution_complete` (output).
 * Ephemeral and checkpoint lines are skipped. Pure: no I/O, no database.
 */

/** `events.jsonl`, `events.v2.jsonl` and the `.gz` of either: the one file of a session folder that is indexed. */
export const EVENTS_FILE = /^events(?:\.v\d+)?\.jsonl(?:\.gz)?$/

/** A cheap scan so `session.binary_asset` (base64) and the deltas are never parsed. */
const INTERESTING = /"type"\s*:\s*"(?:session\.start|session\.context_changed|user\.message|assistant\.message|tool\.execution_start|tool\.execution_complete)"/

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The parsed line when it is a persisted event (JSON object, string `type`, object `data`, not ephemeral, not a checkpoint); null otherwise. Shared with the replay. */
export function copilotEventLine(line: string): { type: string; data: Record<string, unknown>; timestamp?: string } | null {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return null
  }
  if (!isObject(value) || typeof value['type'] !== 'string' || !isObject(value['data'])) return null
  if (value['ephemeral'] === true || value['checkpoint'] === true) return null
  return { type: value['type'], data: value['data'], ...(typeof value['timestamp'] === 'string' ? { timestamp: value['timestamp'] } : {}) }
}

/** The incremental form the indexer feeds line by line (the same shape as `CodexRolloutParser`). */
export class CopilotEventsParser {
  private cwd = ''
  private model = ''
  private startedAt = ''
  private endedAt = ''
  private firstPrompt = ''
  private turns = 0
  private texts: ParsedText[] = []
  private tools: Record<string, number> = {}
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

  private add(kind: ParsedText['kind'], text: string): void {
    this.texts.push({ kind, text })
    this.pendingChars += text.length
  }

  /** Feed one line. Never throws. Returns true when the line was parsed as a persisted event. */
  push(line: string): boolean {
    if (line.length === 0 || !INTERESTING.test(line)) return false
    const ev = copilotEventLine(line)
    if (!ev) return false
    const { type, data } = ev
    this.seen(ev.timestamp ?? '')
    if (type === 'session.start') {
      this.seen(str(data['startTime']))
      const context = isObject(data['context']) ? data['context'] : undefined
      const cwd = str(context?.['cwd'])
      if (cwd && !this.cwd) this.cwd = cwd
      const model = str(data['selectedModel'])
      if (model) this.model = model
    } else if (type === 'session.context_changed') {
      const cwd = str(data['cwd'])
      if (cwd && !this.cwd) this.cwd = cwd
    } else if (type === 'user.message') {
      const source = data['source']
      if (typeof source === 'string' && source !== '' && source !== 'user') return true // a skill or agent prompt, hidden in Copilot's own timeline
      const content = stripHandoverBlock(str(data['content'])) // slice 84a (B5): a carried block is never the user's text
      if (content.length === 0) return true
      this.add('user', capText(content, MESSAGE_CAP))
      this.turns++
      if (!this.firstPromptSeen) {
        this.firstPromptSeen = true
        this.firstPrompt = content
      }
    } else if (type === 'assistant.message') {
      const model = str(data['model'])
      if (model) this.model = model
      const content = str(data['content'])
      if (content.length > 0) this.add('assistant', capText(content, MESSAGE_CAP))
    } else if (type === 'tool.execution_start') {
      const server = str(data['mcpServerName'])
      const tool = str(data['mcpToolName'])
      const name = server && tool ? `mcp:${server}/${tool}` : str(data['toolName']) || 'unknown'
      this.tools[name] = (this.tools[name] ?? 0) + 1
      if (data['arguments'] !== undefined) {
        let json = ''
        try {
          json = JSON.stringify(data['arguments']) ?? ''
        } catch {
          json = ''
        }
        if (json) this.add('tool_input', capText(json, TOOL_INPUT_CAP))
      }
    } else if (type === 'tool.execution_complete') {
      const result = isObject(data['result']) ? data['result'] : undefined
      const error = isObject(data['error']) ? data['error'] : undefined
      const out = str(result?.['detailedContent']) || str(result?.['content']) || str(error?.['message'])
      if (out) this.add('tool_output', capText(out, TOOL_OUTPUT_CAP))
    }
    return true
  }

  /** Everything seen since the last `take()`; resets the accumulators (the first-prompt memory stays). */
  take(): ParsedSession {
    const out: ParsedSession = {
      sessionId: '', cwd: this.cwd, startedAt: this.startedAt, endedAt: this.endedAt, firstPrompt: this.firstPrompt, customTitle: '', aiTitle: '', model: this.model,
      turns: this.turns, tools: this.tools, files: {}, texts: this.texts
    }
    this.cwd = ''
    this.model = ''
    this.startedAt = ''
    this.endedAt = ''
    this.firstPrompt = ''
    this.turns = 0
    this.texts = []
    this.tools = {}
    this.pendingChars = 0
    return out
  }
}
