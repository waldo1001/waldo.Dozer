import { dirname, join } from 'node:path'
import type { Account, ChatEvent, SessionSummary } from '../../shared/contracts'
import { CONVERSATION, linesToEvents, readLines, REPLAY_MAX_TOOL_OUTPUT } from '../archive/replay'
import { findTranscript } from '../archive/sessionEnd'
import { locateHandoverSource, type ArchiveFileForHandover } from '../handover/source'
import { agentLinks, loadSubagents, type SubagentLoad } from './subagentHistory'

/**
 * Slice 29 (decision 101): the earlier conversation of a session that is loaded from the database after a restart, rebuilt from
 * its transcript with slice 11's `linesToEvents` (the same `translate` as the live stream). Read-only: the live transcript and the
 * archive copy are only read, nothing is written anywhere (decisions 62, 63, 69).
 */

export const HISTORY_MAX_LINES = 2_000
export const HISTORY_MAX_CHARS = 32 * 1024 * 1024
export const HISTORY_MAX_TOOL_OUTPUT = REPLAY_MAX_TOOL_OUTPUT
export const HISTORY_DEADLINE_MS = 10_000

/** `continuedFromId` (slice 34, P11): the source of a started continuation, whose `subagents` folder is read too. */
export type HistorySubject = Pick<SessionSummary, 'id' | 'projectPath'> & { accountId: string | null | undefined; continuedFromId?: string | null }

export type HistoryLoad =
  | { kind: 'loaded'; events: ChatEvent[]; from: 'account' | 'archive'; dropped: number; subagents?: SubagentLoad }
  | { kind: 'missing' }
  | { kind: 'failed'; reason: string }

export interface ReadHistoryOptions {
  maxLines?: number
  maxChars?: number
  maxToolOutput?: number
  deadlineMs?: number
  now?: () => number
  /** Called once with the kept raw lines, before they are turned into events (slice 34: the links to subagent files). */
  onKept?: (lines: readonly string[]) => void
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** B2: the latest conversation lines of one transcript file, as chat events. Never throws. */
export async function readHistory(file: { path: string; gz: boolean; from: 'account' | 'archive' }, options: ReadHistoryOptions = {}): Promise<HistoryLoad> {
  const maxLines = options.maxLines ?? HISTORY_MAX_LINES
  const maxChars = options.maxChars ?? HISTORY_MAX_CHARS
  const deadlineMs = options.deadlineMs ?? HISTORY_DEADLINE_MS
  const now = options.now ?? Date.now
  const started = now()
  // A tail buffer: `head` is the index of the oldest kept line; the array is compacted now and then.
  let kept: string[] = []
  let head = 0
  let keptChars = 0
  let dropped = 0
  try {
    for await (const raw of readLines(file.path, file.gz)) {
      if (now() - started > deadlineMs) return { kind: 'failed', reason: `it took longer than ${deadlineMs / 1000} seconds` }
      if (raw.length === 0 || !CONVERSATION.test(raw)) continue
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        continue // a partial last line
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue
      const line = parsed as Record<string, unknown>
      // Slice 42 (decision 294): the output of a local command is a `system/local_command` line with no `message`; no other system line passes.
      const localCommand = line['type'] === 'system' && line['subtype'] === 'local_command'
      if (line['type'] !== 'user' && line['type'] !== 'assistant' && !localCommand) continue
      if (line['isSidechain'] === true || line['isMeta'] === true) continue
      if (!localCommand && (typeof line['message'] !== 'object' || line['message'] === null || Array.isArray(line['message']))) continue
      kept.push(raw)
      keptChars += raw.length
      while (kept.length - head > maxLines || (keptChars > maxChars && kept.length - head > 1)) {
        keptChars -= kept[head]!.length
        head++
        dropped++
      }
      if (head > 1024) {
        kept = kept.slice(head)
        head = 0
      }
    }
    if (now() - started > deadlineMs) return { kind: 'failed', reason: `it took longer than ${deadlineMs / 1000} seconds` }
  } catch (error) {
    return { kind: 'failed', reason: messageOf(error) }
  }
  const keptLines = kept.slice(head)
  options.onKept?.(keptLines)
  const events = linesToEvents(keptLines, { maxToolOutput: options.maxToolOutput ?? HISTORY_MAX_TOOL_OUTPUT, maxEvents: Infinity })
  return { kind: 'loaded', events, from: file.from, dropped }
}

/** B1: the live account's transcript first, then the archive copy (P5), else missing. Never writes. */
export async function loadSessionHistory(args: {
  subject: HistorySubject
  account: Pick<Account, 'configDir'> | undefined
  archiveFiles: (sessionId: string, accountId: string) => ArchiveFileForHandover[]
  options?: ReadHistoryOptions
}): Promise<HistoryLoad> {
  const { subject, account, archiveFiles, options } = args
  try {
    if (account) {
      const path = await findTranscript(account.configDir, subject.projectPath, subject.id)
      if (path) {
        // Slice 34a (R1): the subagent turns, on the account branch only (P10). A failure there never touches the main history.
        let mainLinks = new Map<string, string>()
        const onKept = (lines: readonly string[]): void => {
          options?.onKept?.(lines)
          mainLinks = agentLinks(lines)
        }
        const load = await readHistory({ path, gz: false, from: 'account' }, { ...options, onKept })
        if (load.kind !== 'loaded') return load
        const folders = [join(dirname(path), subject.id, 'subagents')]
        if (subject.continuedFromId) folders.push(join(dirname(path), subject.continuedFromId, 'subagents'))
        let subagents: SubagentLoad
        try {
          subagents = await loadSubagents({ folders, mainEvents: load.events, mainLinks })
        } catch (error) {
          subagents = { events: [], shortened: 0, failed: true, reason: messageOf(error) }
        }
        return { ...load, subagents }
      }
    }
    if (subject.accountId) {
      const source = await locateHandoverSource({
        summary: { id: subject.id, projectPath: subject.projectPath },
        sourceAccount: undefined,
        sourceAccountId: subject.accountId,
        archiveFiles
      })
      const main = source?.files.find((f) => f.relPath.split('/').length === 3 && f.relPath.endsWith(`/${subject.id}.jsonl`))
      if (main) return await readHistory({ path: main.from, gz: main.gz, from: 'archive' }, options)
    }
    return { kind: 'missing' }
  } catch (error) {
    return { kind: 'failed', reason: messageOf(error) }
  }
}

/** B3: what the log shows for a load, in order. Pure. Nothing here is ever emitted as `session:event`. */
export function historyEvents(load: HistoryLoad, context: { continuation: boolean; at: string; local?: boolean }): ChatEvent[] {
  const notice = (level: 'info' | 'warning', text: string): ChatEvent => ({ type: 'notice', level, text, at: context.at })
  if (load.kind === 'missing') {
    return [notice('warning', 'This session is from an earlier run, and its transcript is neither in its account nor in the archive, so its earlier messages cannot be shown.')]
  }
  if (load.kind === 'failed') {
    return [notice('warning', `This session is from an earlier run; its transcript could not be read (${load.reason}), so its earlier messages are not shown here.`)]
  }
  const out: ChatEvent[] = []
  if (load.dropped > 0) {
    out.push(notice('info', `Only the latest part of this session is shown: ${load.dropped.toLocaleString('en-US')} older transcript lines are left out. The Archive has the whole conversation.`))
  }
  const subagents = load.subagents
  if (subagents?.failed) out.push(notice('info', 'Some subagent turns could not be read, so those cards show only their result.'))
  if (subagents && subagents.shortened > 0) {
    const who = subagents.shortened === 1 ? '1 subagent is' : `${subagents.shortened.toLocaleString('en-US')} subagents are`
    out.push(notice('info', `${who} left out or shortened here: over the limit for one session.`))
  }
  out.push(...load.events)
  if (subagents) out.push(...subagents.events)
  if (context.continuation) {
    // Slice 186e (P30, decision 2181): on a local model account the usage sentence is untrue; the context window is the limit.
    out.push(
      notice(
        'info',
        context.local === true
          ? "Continued from another account: the conversation above was copied here. Your first message re-reads all of it; a long conversation may not fit in this model's context window."
          : "Continued from another account: the conversation above was copied here. Your first message re-reads it without the prompt cache, which uses more of this account's usage than a normal turn."
      )
    )
  } else if (load.events.length > 0) {
    out.push(notice('info', `The messages above are from an earlier run of this session, read from its ${load.from === 'archive' ? 'archive copy' : 'transcript'}. Send a message to continue it.`))
  } else {
    out.push(notice('info', 'This session is from an earlier run. Send a message to resume it.'))
  }
  return out
}
