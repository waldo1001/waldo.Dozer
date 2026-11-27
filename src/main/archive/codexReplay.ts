import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { Account, ChatEvent, SessionSummary } from '../../shared/contracts'
import type { CodexConnection } from '../codex/connection'
import { codexHandshake, createRpcPeer } from '../codex/rpc'
import { log } from '../platform/log'
import { historyEvents } from '../sessions/codex/history'
import { inspectPicture, type PictureRecorder } from '../sessions/codex/pictures'
import type { Turn } from '../sessions/codex/translate'
import { rolloutTexts, rolloutThreadId } from './index/codexRollout'
import { isCodexAccount } from '../../shared/provider'
import { limitEvents, readLines, type ReplayOptions } from './replay'

/**
 * Slice 77b (decisions 814, 815, 638): the replay of a Codex conversation in the archive. READ ONLY: nothing is written into the archive or into a
 * Codex home (decisions 19, 33, 828); the one process it starts is the account's own `codex app-server`, which answers `thread/read` and is stopped again.
 *
 *  1. `thread/read { threadId, includeTurns: true }` through a short process on the account (the pattern of `createCodexModels`), turned into events by
 *     `historyEvents`: the same cards as a live session, pictures included.
 *  2. When the account is gone or the read fails: the archived rollout (`<archive>/<account id>/codex/sessions|archived_sessions/**`, the newest version)
 *     read best effort with the rules of `rolloutTexts` into messages, behind a notice. `.zst` copies are not read (decision 810).
 *
 * The pictures of a replay are looked up by item id in a small memory of what the last replays saw (`archivePictureCandidates`).
 */

export const ARCHIVE_COPY_NOTICE = 'Shown from the archive copy: only the messages, without tools or pictures.'
export const NO_ARCHIVE_COPY = 'The archive has no copy of this Codex conversation.'
/** The time `thread/read` may take, the process start excluded (decision 638: the pinned binary is the reader). */
export const READ_TIMEOUT_MS = 30_000
/** At most this many sessions keep their picture paths in memory; the oldest goes first. */
const MAX_REMEMBERED = 20
const MAX_EVENTS = 20_000
const SAFE_NAME = /^[A-Za-z0-9._-]+$/
/** The same cheap pre-filter as the indexer: only the lines that can hold a message are kept in memory. */
const INTERESTING = /"type"\s*:\s*"(?:session_meta|event_msg)"/

export interface CodexReplayInput {
  summary: SessionSummary
  /** The live account of the session, or undefined when it is gone: the archive copy is used then. */
  account: Account | undefined
  connect?: (account: Account) => CodexConnection
  /** `<CLAUNES_HOME>/archive`. */
  archiveRoot: string
  /** The app version, sent as `clientInfo.version`. */
  version?: string
  now?: () => Date
  /** The limits of the Claude replay by default (`REPLAY_MAX_TOOL_OUTPUT`, `REPLAY_MAX_EVENTS`); tests pass smaller ones. */
  limits?: ReplayOptions
}

// ---- pictures ----

interface RememberedPictures {
  accountId: string
  archiveRoot: string
  paths: Map<string, string>
}
const remembered = new Map<string, RememberedPictures>()

/** Forgets the picture paths of one session (the end of a replay view, and tests). */
export function forgetArchivePictures(sessionId: string): void {
  remembered.delete(sessionId)
}

/** `<archive>/<account id>/codex`, or null for an account id that is not a plain name (it joins into a path). */
export function archiveCodexHome(archiveRoot: string, accountId: string | null | undefined): string | null {
  if (!accountId || accountId === '.' || accountId === '..' || !SAFE_NAME.test(accountId)) return null
  return join(archiveRoot, accountId, 'codex')
}

/**
 * The place of a picture's saved path in the archive copy: `<archive home>/generated_images/<what follows the last generated_images folder>`.
 * Null when no `generated_images` folder is on the path, nothing follows it, or a part of the rest is empty or a dot (the copy is plain files below that folder).
 */
export function archiveCopyPath(archiveHome: string, rawSavedPath: string): string | null {
  // A saved path on Windows has backslashes; on POSIX a backslash is a legal file name character, so only normalise there.
  const savedPath = process.platform === 'win32' ? rawSavedPath.replaceAll('\\', '/') : rawSavedPath
  const marker = '/generated_images/'
  const at = savedPath.lastIndexOf(marker)
  const tail = at >= 0 ? savedPath.slice(at + marker.length) : savedPath.startsWith('generated_images/') ? savedPath.slice('generated_images/'.length) : null
  if (tail === null || tail === '' || tail.includes('\0')) return null
  const parts = tail.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  return join(archiveHome, 'generated_images', ...parts)
}

/**
 * Where a picture of the last replay of `sessionId` may be: the account's own folder first, then the archive copy. Each candidate is still checked by
 * `inspectPicture` against its own `generated_images` folder (decision 792: realpath inside it, no link, a regular file, 20 MB, a signature); the path of
 * the archive copy is the only extra root. Empty when the replay never saw this item.
 */
export function archivePictureCandidates(sessionId: string, itemId: string, account: Account | undefined): Array<{ path: string; home: string }> {
  const entry = remembered.get(sessionId)
  const saved = entry?.paths.get(itemId)
  if (!entry || saved === undefined) return []
  const out: Array<{ path: string; home: string }> = []
  if (account && isCodexAccount(account)) out.push({ path: saved, home: account.configDir })
  const home = archiveCodexHome(entry.archiveRoot, entry.accountId)
  const copy = home ? archiveCopyPath(home, saved) : null
  if (home && copy) out.push({ path: copy, home })
  return out
}

function remember(sessionId: string, accountId: string, archiveRoot: string): RememberedPictures {
  remembered.delete(sessionId)
  const entry: RememberedPictures = { accountId, archiveRoot, paths: new Map() }
  remembered.set(sessionId, entry)
  if (remembered.size > MAX_REMEMBERED) remembered.delete(remembered.keys().next().value as string)
  return entry
}

/** The size of a picture for its event: the account's file, else the archive copy, else unknown (the event still comes). */
function recorderFor(sessionId: string, account: Account | undefined, entry: RememberedPictures): PictureRecorder {
  return {
    record(itemId, path) {
      entry.paths.set(itemId, path)
      for (const candidate of archivePictureCandidates(sessionId, itemId, account)) {
        try {
          const { bytes, width, height } = inspectPicture(candidate.path, candidate.home)
          return { bytes, width, height }
        } catch {
          // the next candidate
        }
      }
      return { bytes: 0, width: null, height: null }
    }
  }
}

// ---- thread/read ----

/** Starts one short `codex app-server` on the account, reads the thread with its turns, and stops the process. Throws on any failure. */
async function readThread(account: Account, connect: (account: Account) => CodexConnection, threadId: string, version: string): Promise<{ turns: Turn[]; model: string | null }> {
  let connection: CodexConnection | undefined
  try {
    connection = connect(account)
    const peer = createRpcPeer(connection.transport, { defaultTimeoutMs: READ_TIMEOUT_MS })
    await codexHandshake(peer, { version, experimentalApi: true })
    const answer = await peer.request<{ thread?: { turns?: unknown; model?: unknown } }>('thread/read', { threadId, includeTurns: true }, { timeoutMs: READ_TIMEOUT_MS })
    const turns = answer?.thread?.turns
    if (!Array.isArray(turns)) throw new Error('thread/read answered no turns')
    return { turns: turns as Turn[], model: typeof answer.thread?.model === 'string' ? answer.thread.model : null }
  } finally {
    await connection?.stop().catch((error: unknown) => log('warn', 'archive', 'stopping the replay app-server failed', { error: String(error) }))
  }
}

// ---- the archive copy ----

/** `rollout-<time>-<thread id>[.v<n>].jsonl[.gz]` below `dir`; links are skipped. */
async function copiesIn(dir: string, threadId: string, found: Array<{ path: string; version: number }>): Promise<void> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await copiesIn(path, threadId, found)
    else if (entry.isFile() && rolloutThreadId(entry.name) === threadId) found.push({ path, version: Number(/\.v(\d+)\.jsonl/.exec(entry.name)?.[1] ?? 1) })
  }
}

/** The newest archived copy of the thread's rollout (highest version; the plain name is version 1), or undefined. */
async function newestCopy(archiveHome: string, threadId: string): Promise<string | undefined> {
  const found: Array<{ path: string; version: number }> = []
  for (const folder of ['sessions', 'archived_sessions']) await copiesIn(join(archiveHome, folder), threadId, found)
  found.sort((a, b) => b.version - a.version || (a.path.endsWith('.gz') ? 1 : 0) - (b.path.endsWith('.gz') ? 1 : 0) || a.path.localeCompare(b.path))
  return found[0]?.path
}

async function fromArchiveCopy(summary: SessionSummary, archiveRoot: string, now: () => Date, maxEvents: number): Promise<ChatEvent[]> {
  const home = archiveCodexHome(archiveRoot, summary.accountId)
  const threadId = summary.codexThreadId
  const file = home && threadId ? await newestCopy(home, threadId) : undefined
  if (!file) throw new Error(NO_ARCHIVE_COPY)
  const lines: string[] = []
  for await (const line of readLines(file)) if (INTERESTING.test(line)) lines.push(line)
  const at = (await fs.stat(file).then((st) => st.mtime, () => now())).toISOString()
  const events: ChatEvent[] = [{ type: 'notice', level: 'info', text: ARCHIVE_COPY_NOTICE, at }]
  for (const entry of rolloutTexts(lines).entries.slice(0, maxEvents)) {
    const id = `archive-${events.length}`
    events.push(
      entry.kind === 'user'
        ? { type: 'user_message', id, text: entry.text, attachments: [], at }
        : { type: 'assistant_message', messageId: id, blocks: [{ type: 'text', text: entry.text }], model: '<archive>', at, parentToolUseId: null }
    )
  }
  return events
}

/** B3: the conversation of a Codex session as chat events. Throws `NO_ARCHIVE_COPY` when neither Codex nor the archive has it. */
export async function codexReplay(input: CodexReplayInput): Promise<ChatEvent[]> {
  const { summary, connect, archiveRoot } = input
  // Only a Codex account is ever started or read: the folder of a Claude account is its config dir (decisions 62, 65). Anything else is the archive copy.
  const account = input.account && isCodexAccount(input.account) ? input.account : undefined
  const now = input.now ?? ((): Date => new Date())
  const threadId = summary.codexThreadId
  if (!threadId) throw new Error('This session has no Codex thread.')
  const entry = remember(summary.id, summary.accountId ?? '', archiveRoot)
  if (account && connect) {
    try {
      const { turns, model } = await readThread(account, connect, threadId, input.version ?? '0.0.0')
      return limitEvents(historyEvents(turns, false, { model: summary.model ?? model, now, pictures: recorderFor(summary.id, account, entry) }), input.limits)
    } catch (error) {
      log('info', 'archive', 'thread/read failed, using the archive copy', { sessionId: summary.id, error: error instanceof Error ? error.message : String(error) })
    }
  }
  entry.paths.clear() // the archive copy has no pictures (B3.2)
  return limitEvents(await fromArchiveCopy(summary, archiveRoot, now, input.limits?.maxEvents ?? MAX_EVENTS), input.limits)
}
