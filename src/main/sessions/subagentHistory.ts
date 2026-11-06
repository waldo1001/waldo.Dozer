import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { ChatEvent } from '../../shared/contracts'
import { CONVERSATION, linesToEvents, readLines, REPLAY_MAX_TOOL_OUTPUT } from '../archive/replay'

/**
 * Slice 34a (decisions 171-182): the conversation of subagents, restored after a restart from `<id>/subagents/agent-<agentId>.jsonl`
 * (and its `.meta.json`), and tagged with the id of the `Agent` card it belongs to, so the reducer nests it there. Read-only: nothing
 * is written, moved or linked (decisions 62, 63, 69). Nothing here throws; a failure is reported in `SubagentLoad`.
 */

export const SUBAGENT_MAX_AGENTS = 50
export const SUBAGENT_MAX_LINES = 2_000
export const SUBAGENT_MAX_CHARS = 16 * 1024 * 1024
// Same value as `HISTORY_MAX_TOOL_OUTPUT` (history.ts); taken from replay.ts so the two modules do not import each other's constants.
export const SUBAGENT_MAX_TOOL_OUTPUT = REPLAY_MAX_TOOL_OUTPUT
export const SUBAGENT_DEADLINE_MS = 10_000

export interface SubagentLoad {
  events: ChatEvent[]
  /** Subagents (files) that are left out or cut because of a limit. */
  shortened: number
  failed: boolean
  /** The first error's message, or `it took longer than 10 seconds`; null when nothing failed. Never transcript content. */
  reason: string | null
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** R4. `agentId` to the id of the `tool_use` whose result carries it (`toolUseResult.agentId` beside the `tool_result` block). Pure. */
export function agentLinks(lines: Iterable<string>): Map<string, string> {
  const links = new Map<string, string>()
  for (const raw of lines) {
    if (!raw.includes('"toolUseResult"')) continue
    let line: unknown
    try {
      line = JSON.parse(raw)
    } catch {
      continue
    }
    if (!isObject(line) || line['type'] !== 'user') continue
    const result = line['toolUseResult']
    if (!isObject(result) || typeof result['agentId'] !== 'string' || result['agentId'] === '') continue
    const message = line['message']
    const content = isObject(message) ? message['content'] : undefined
    if (!Array.isArray(content)) continue
    const block = content.find((b) => isObject(b) && b['type'] === 'tool_result' && typeof b['tool_use_id'] === 'string')
    if (isObject(block)) links.set(result['agentId'], block['tool_use_id'] as string)
  }
  return links
}

interface Candidate {
  agentId: string
  path: string
  metaPath: string
  mtimeMs: number
  done: boolean
  /** `undefined`: the meta file is not read yet; `null`: it gives no usable id. */
  metaLink?: string | null
}

const toolIdsOf = (events: readonly ChatEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'tool_use' ? [b.id] : [])) : []))

/** R3: only `toolUseId` of the meta file is read. A missing or bad file is no failure. */
async function readMetaLink(path: string): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(path, 'utf8'))
    const id = isObject(parsed) ? parsed['toolUseId'] : undefined
    return typeof id === 'string' && id !== '' ? id : null
  } catch {
    return null
  }
}

/**
 * R2 to R8. `folders` are the `subagents` folders in priority order; `mainEvents` and `mainLinks` come from the main history.
 * A subagent is loaded only when its card is already in the log (a fixpoint: parents before children), so the reducer's
 * top-level fallback is never reached.
 */
export async function loadSubagents(args: {
  folders: string[]
  mainEvents: ChatEvent[]
  mainLinks: Map<string, string>
  options?: {
    maxAgents?: number
    maxLines?: number
    maxChars?: number
    deadlineMs?: number
    now?: () => number
  }
}): Promise<SubagentLoad> {
  const { folders, mainEvents, mainLinks, options = {} } = args
  const maxAgents = options.maxAgents ?? SUBAGENT_MAX_AGENTS
  const maxLines = options.maxLines ?? SUBAGENT_MAX_LINES
  const maxChars = options.maxChars ?? SUBAGENT_MAX_CHARS
  const deadlineMs = options.deadlineMs ?? SUBAGENT_DEADLINE_MS
  const now = options.now ?? Date.now
  const started = now()
  const events: ChatEvent[] = []
  let shortened = 0
  let failed = false
  let reason: string | null = null
  const fail = (why: string): void => {
    failed = true
    reason ??= why
  }
  const late = (): boolean => now() - started > deadlineMs
  const lateReason = `it took longer than ${deadlineMs / 1000} seconds`

  try {
    // R2: the files, the first folder wins for one agent id; symlinks and other non-files are skipped.
    const byAgent = new Map<string, Candidate>()
    for (const folder of folders) {
      let names: string[]
      try {
        names = await fs.readdir(folder)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== 'ENOENT' && code !== 'ENOTDIR') fail(messageOf(error))
        continue
      }
      for (const name of names) {
        const match = /^agent-(.+)\.jsonl$/.exec(name)
        if (!match) continue
        const agentId = match[1]!
        if (byAgent.has(agentId)) continue
        try {
          const st = await fs.lstat(join(folder, name))
          if (!st.isFile()) continue
          byAgent.set(agentId, {
            agentId,
            path: join(folder, name),
            metaPath: join(folder, `agent-${agentId}.meta.json`),
            mtimeMs: st.mtimeMs,
            done: false
          })
        } catch (error) {
          fail(messageOf(error))
        }
      }
    }

    // R7: the newest `maxAgents` files; the rest only count.
    const sorted = [...byAgent.values()].sort((a, b) => b.mtimeMs - a.mtimeMs || (a.agentId < b.agentId ? -1 : a.agentId > b.agentId ? 1 : 0))
    const candidates = sorted.slice(0, maxAgents)
    shortened += sorted.length - candidates.length

    const known = new Set(toolIdsOf(mainEvents))
    const links = new Map(mainLinks)
    let usedChars = 0
    let stop = false

    // R5: repeat until a pass loads nothing.
    let progress = true
    while (progress && !stop) {
      progress = false
      for (const c of candidates) {
        if (c.done) continue
        if (c.metaLink === undefined) c.metaLink = await readMetaLink(c.metaPath)
        const link = c.metaLink ?? links.get(c.agentId)
        if (!link || !known.has(link)) continue
        if (late()) {
          fail(lateReason)
          stop = true
          break
        }
        c.done = true
        progress = true
        // Read the conversation lines of this file, keeping the latest `maxLines`.
        let kept: string[] = []
        let head = 0
        let keptChars = 0
        let cut = false
        let count = 0
        try {
          for await (const raw of readLines(c.path, false)) {
            if (++count % 512 === 0 && late()) throw new Error(lateReason)
            if (raw.length === 0 || !CONVERSATION.test(raw)) continue
            let parsed: unknown
            try {
              parsed = JSON.parse(raw)
            } catch {
              continue // a partial line
            }
            if (!isObject(parsed) || (parsed['type'] !== 'user' && parsed['type'] !== 'assistant') || parsed['isMeta'] === true || !isObject(parsed['message']))
              continue
            kept.push(raw)
            keptChars += raw.length
            while (kept.length - head > maxLines) {
              keptChars -= kept[head]!.length
              head++
              cut = true
            }
            if (head > 1024) {
              kept = kept.slice(head)
              head = 0
            }
          }
        } catch (error) {
          fail(messageOf(error))
          if (messageOf(error) === lateReason) stop = true
          if (stop) break
          continue
        }
        const lines = kept.slice(head)
        if (usedChars + keptChars > maxChars) {
          shortened++ // not loaded; a later, smaller file can still fit
          continue
        }
        if (cut) shortened++
        usedChars += keptChars
        const own = linesToEvents(lines, {
          subagentOf: link,
          maxToolOutput: SUBAGENT_MAX_TOOL_OUTPUT,
          maxEvents: Infinity
        })
        events.push(...own)
        for (const id of toolIdsOf(own)) known.add(id)
        for (const [agentId, toolId] of agentLinks(lines)) if (!links.has(agentId)) links.set(agentId, toolId)
      }
    }
  } catch (error) {
    fail(messageOf(error))
  }
  return { events, shortened, failed, reason }
}
