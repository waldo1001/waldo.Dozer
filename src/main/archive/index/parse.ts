/**
 * Transcript JSONL parser (docs/SDK-FACTS.md, "Transcript JSONL"). Pure: no I/O, no database. Unknown line types and
 * unparseable lines (a partial last line while a session runs) are skipped, never fatal.
 *
 * `TranscriptParser` is incremental so the indexer can feed it in slices and take what accumulated after each slice;
 * `parseTranscript` is the one-shot form.
 */

export type TextKind = 'title' | 'user' | 'assistant' | 'tool_input' | 'tool_output'

export interface ParsedText {
  kind: Exclude<TextKind, 'title'>
  text: string
}

export interface ParsedSession {
  sessionId: string
  cwd: string
  startedAt: string
  endedAt: string
  /** The first human prompt of a non-sidechain conversation. */
  firstPrompt: string
  /** `custom-title` line: a title the user chose (rename). Last one wins. */
  customTitle: string
  /** `ai-title` line: a generated title (observed on 2.1.x). Last one wins. */
  aiTitle: string
  model: string
  /** Count of non-sidechain human user messages. */
  turns: number
  tools: Record<string, number>
  /** Paths from Read/Edit/Write/MultiEdit (and NotebookEdit) inputs. */
  files: Record<string, number>
  texts: ParsedText[]
}

/** Decision 32 / spec: one tool output block is indexed up to this many characters. */
export const TOOL_OUTPUT_CAP = 20_000
/** Not in the spec: the same cap for one tool input, so a Write of a big file cannot bloat the index. */
export const TOOL_INPUT_CAP = 20_000
/** Not in the spec: user and assistant text blocks, so one huge paste cannot bloat the index. */
export const MESSAGE_CAP = 200_000

const INTERESTING = /"type"\s*:\s*"(?:user|assistant|custom-title|ai-title)"/

const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

/** Cuts at `max` characters, backing off to a space within the last 100 so a token is not split mid-way. */
export function capText(text: string, max: number): string {
  if (text.length <= max) return text
  let end = max
  const space = text.lastIndexOf(' ', max)
  if (space > max - 100) end = space
  const code = text.charCodeAt(end - 1)
  if (code >= 0xd800 && code <= 0xdbff) end-- // do not leave half a surrogate pair
  return text.slice(0, end)
}

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function blockText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (isObject(block) && block['type'] === 'text' && typeof block['text'] === 'string') parts.push(block['text'])
  }
  return parts.join('\n')
}

/** The side channel of a tool result. A string, or an object whose useful text is in stdout/stderr/content. */
function toolUseResultText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!isObject(value)) return ''
  const parts: string[] = []
  for (const key of ['stdout', 'stderr', 'output', 'content', 'text', 'error']) {
    const v = value[key]
    if (typeof v === 'string' && v.length > 0) parts.push(v)
  }
  const file = value['file']
  if (isObject(file) && typeof file['content'] === 'string') parts.push(file['content'])
  return parts.join('\n')
}

export class TranscriptParser {
  private acc!: Accumulator
  private firstPromptSeen = false
  private pendingChars = 0

  constructor() {
    this.reset()
  }

  /** Characters of text collected since the last `take()`: the indexer cuts a slice when this gets large. */
  get pendingTextChars(): number {
    return this.pendingChars
  }

  private reset(): void {
    this.pendingChars = 0
    this.acc = {
      sessionId: '', cwd: '', startedAt: '', endedAt: '', firstPrompt: '', customTitle: '', aiTitle: '', model: '', turns: 0,
      tools: new Map(), files: new Map(), texts: []
    }
  }

  /** Feed one line. Never throws. Returns true when the line was parsed as a JSON object. */
  push(line: string): boolean {
    if (line.length === 0) return false
    // Most bytes of a transcript are lines nobody indexes (api-request blobs, file-history snapshots, attachments).
    // A cheap scan for the four types that matter saves parsing them. Lines that mention a type only inside a
    // string still pass and are parsed, so this never loses a line; it only skips lines that cannot match.
    if (!INTERESTING.test(line)) return false
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      return false
    }
    if (!isObject(value)) return false
    this.handle(value)
    return true
  }

  /** Everything seen since the last `take()`. Resets the accumulators (the first-prompt memory stays). */
  take(): ParsedSession {
    const a = this.acc
    this.reset()
    return {
      sessionId: a.sessionId, cwd: a.cwd, startedAt: a.startedAt, endedAt: a.endedAt, firstPrompt: a.firstPrompt,
      customTitle: a.customTitle, aiTitle: a.aiTitle, model: a.model, turns: a.turns,
      tools: Object.fromEntries(a.tools), files: Object.fromEntries(a.files), texts: a.texts
    }
  }

  private handle(line: Json): void {
    const a = this.acc
    const type = line['type']
    if (type === 'custom-title') {
      const title = str(line['customTitle']).trim()
      if (title) a.customTitle = title
      return
    }
    if (type === 'ai-title') {
      const title = str(line['aiTitle']).trim()
      if (title) a.aiTitle = title
      return
    }
    if (type !== 'user' && type !== 'assistant') return

    const sessionId = str(line['sessionId'])
    if (sessionId && !a.sessionId) a.sessionId = sessionId
    const cwd = str(line['cwd'])
    if (cwd && !a.cwd) a.cwd = cwd
    const at = str(line['timestamp'])
    if (at) {
      if (!a.startedAt || at < a.startedAt) a.startedAt = at
      if (!a.endedAt || at > a.endedAt) a.endedAt = at
    }
    const message = isObject(line['message']) ? line['message'] : undefined
    if (!message) return
    if (type === 'assistant') this.assistant(message)
    else this.user(line, message)
  }

  private addText(a: Accumulator, entry: ParsedText): void {
    a.texts.push(entry)
    this.pendingChars += entry.text.length
  }

  private assistant(message: Json): void {
    const a = this.acc
    const model = str(message['model'])
    if (model && model !== '<synthetic>') a.model = model
    const content = message['content']
    if (typeof content === 'string') {
      if (content) this.addText(a, { kind: 'assistant', text: capText(content, MESSAGE_CAP) })
      return
    }
    if (!Array.isArray(content)) return
    for (const block of content) {
      if (!isObject(block)) continue
      if (block['type'] === 'text') {
        const text = str(block['text'])
        if (text) this.addText(a, { kind: 'assistant', text: capText(text, MESSAGE_CAP) })
      } else if (block['type'] === 'tool_use') {
        const name = str(block['name']) || 'unknown'
        a.tools.set(name, (a.tools.get(name) ?? 0) + 1)
        const input = block['input']
        if (isObject(input)) {
          if (FILE_TOOLS.has(name)) {
            const path = str(input['file_path']) || str(input['notebook_path'])
            if (path) a.files.set(path, (a.files.get(path) ?? 0) + 1)
          }
          let json = ''
          try {
            json = JSON.stringify(input, null, 2)
          } catch {
            json = ''
          }
          this.addText(a, { kind: 'tool_input', text: capText(`${name}\n${json}`, TOOL_INPUT_CAP) })
        } else {
          this.addText(a, { kind: 'tool_input', text: name })
        }
      }
      // thinking, redacted_thinking and anything else: not indexed
    }
  }

  private user(line: Json, message: Json): void {
    const a = this.acc
    const content = message['content']
    const sidechain = line['isSidechain'] === true
    const meta = line['isMeta'] === true
    let humanText = ''
    let hasHumanBlock = false
    let toolOutputs = 0

    if (typeof content === 'string') {
      humanText = content
      hasHumanBlock = true
    } else if (Array.isArray(content)) {
      const humanParts: string[] = []
      for (const block of content) {
        if (!isObject(block)) continue
        if (block['type'] === 'text') {
          hasHumanBlock = true
          humanParts.push(str(block['text']))
        } else if (block['type'] === 'tool_result') {
          const text = blockText(block['content'])
          if (text) {
            this.addText(a, { kind: 'tool_output', text: capText(text, TOOL_OUTPUT_CAP) })
            toolOutputs++
          }
        }
      }
      humanText = humanParts.join('\n')
    }

    if (toolOutputs === 0 && line['toolUseResult'] !== undefined) {
      const text = toolUseResultText(line['toolUseResult'])
      if (text) this.addText(a, { kind: 'tool_output', text: capText(text, TOOL_OUTPUT_CAP) })
    }

    if (meta || !hasHumanBlock) return
    if (humanText) this.addText(a, { kind: 'user', text: capText(humanText, MESSAGE_CAP) })
    if (!sidechain) {
      a.turns++
      if (!this.firstPromptSeen && humanText) {
        this.firstPromptSeen = true
        a.firstPrompt = humanText
      }
    }
  }
}

interface Accumulator {
  sessionId: string
  cwd: string
  startedAt: string
  endedAt: string
  firstPrompt: string
  customTitle: string
  aiTitle: string
  model: string
  turns: number
  tools: Map<string, number>
  files: Map<string, number>
  texts: ParsedText[]
}

export function parseTranscript(lines: Iterable<string>): ParsedSession {
  const parser = new TranscriptParser()
  for (const line of lines) parser.push(line)
  return parser.take()
}
