import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { Account, ChatEvent, SessionSummary } from '../../shared/contracts'
import { isCopilotAccount } from '../../shared/provider'
import { paths } from '../platform/paths'
import { historyEvents } from '../sessions/copilot/history'
import { copilotPictureDir, createCopilotPictures } from '../sessions/copilot/pictures'
import type { CopilotEvent } from '../sessions/copilot/translate'
import { SESSION_DIR } from './copy/copilotLayout'
import { copilotEventLine } from './index/copilotEvents'
import { limitEvents, readLines, type ReplayOptions } from './replay'

/**
 * Slice 80b (decisions 848, 852, P4, P7): the replay of a Copilot conversation in the archive. READ ONLY and without a runtime: a
 * `resumeSession` for a read would append `session.resume` to the user's session and needs the login (docs/COPILOT-FACTS.md, probe S-6), so the
 * files are read instead. Nothing is written into a Copilot home or into the archive.
 *
 *  1. `<account.configDir>/session-state/<id>/events.jsonl` when the session's account is a live Copilot account and that path is a regular file;
 *  2. else the newest copy in `<archive>/<account id>/copilot/session-state/<id>/` (highest `.v<n>`, the plain name is version 1; a plain file before
 *     its `.gz` of the same version).
 *
 * The lines go through `copilotEventLine` (ephemeral and checkpoint lines and every line that is not an event are skipped, a cut last line included)
 * and 74b's `historyEvents`, without its 300-event cap, then through `limitEvents` with the window's limits (the export passes none).
 */

export const NO_COPILOT_COPY = 'The archive has no copy of this Copilot session.'
export const NO_COPILOT_SESSION = 'This session has no Copilot session.'

/** `session.binary_asset` carries base64 bytes; since slice 85a an image of it may be a picture, so only the other kinds (a resource) are never parsed. */
const BINARY_ASSET = /"type"\s*:\s*"session\.binary_asset"/
const IMAGE_ASSET = /"type"\s*:\s*"image"/
const EVENTS_COPY = /^events(?:\.v(\d+))?\.jsonl(\.gz)?$/

export interface CopilotReplayInput {
  summary: SessionSummary
  /** The live account of the session, or undefined when it is gone: the archive copy is used then. Only a Copilot account is read. */
  account: Account | undefined
  /** `<CLAUNES_HOME>/archive`. */
  archiveRoot: string
  /** The limits of the Claude replay by default (`REPLAY_MAX_TOOL_OUTPUT`, `REPLAY_MAX_EVENTS`); the export passes `EXPORT_REPLAY_LIMITS`. */
  limits?: ReplayOptions
}

/** `<home>/session-state/<id>/events.jsonl` when it is a regular file and `session-state` and `<id>` are real folders (no symlink on the way), and `id` is a plain name; else null. */
export async function copilotSessionFile(configDir: string, copilotSessionId: string): Promise<string | null> {
  if (!SESSION_DIR.test(copilotSessionId)) return null
  // `session-state` and the session folder must be real folders too (not symlinks): a link there would lead the read out of the home.
  const state = join(configDir, 'session-state')
  const folder = join(state, copilotSessionId)
  const path = join(folder, 'events.jsonl')
  try {
    if (!(await fs.lstat(state)).isDirectory() || !(await fs.lstat(folder)).isDirectory()) return null
    return (await fs.lstat(path)).isFile() ? path : null
  } catch {
    return null
  }
}

/** The newest copy of the session's events file in the archive, or null. */
async function newestArchiveCopy(archiveRoot: string, accountId: string, copilotSessionId: string): Promise<string | null> {
  if (!SESSION_DIR.test(accountId) || !SESSION_DIR.test(copilotSessionId)) return null
  const dir = join(archiveRoot, accountId, 'copilot', 'session-state', copilotSessionId)
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return null
  }
  let best: { path: string; version: number; gz: boolean } | null = null
  for (const entry of entries) {
    const match = entry.isFile() ? EVENTS_COPY.exec(entry.name) : null
    if (!match) continue
    const version = match[1] === undefined ? 1 : Number(match[1])
    const gz = match[2] !== undefined
    if (!best || version > best.version || (version === best.version && best.gz && !gz)) best = { path: join(dir, entry.name), version, gz }
  }
  return best?.path ?? null
}

export interface CopilotEventsSource {
  kind: 'account' | 'archive'
  path: string
  /** `lstat` size of the file as it is on disk (gzipped for an archive copy). */
  bytes: number
}

/**
 * Slice 84a (B2.3): the file `copilotReplay` reads, picked without reading it: the account's own `events.jsonl` (a live Copilot account), else the
 * newest archive copy; `undefined` when the session has no Copilot session id or neither exists. Read only.
 */
export async function copilotEventsSource(input: { summary: SessionSummary; account: Account | undefined; archiveRoot: string }): Promise<CopilotEventsSource | undefined> {
  const { summary, account } = input
  const id = summary.copilotSessionId
  if (!id) return undefined
  const own = account && isCopilotAccount(account) ? await copilotSessionFile(account.configDir, id) : null
  const path = own ?? (await newestArchiveCopy(input.archiveRoot, summary.accountId ?? '', id))
  if (!path) return undefined
  try {
    return { kind: own ? 'account' : 'archive', path, bytes: (await fs.lstat(path)).size }
  } catch {
    return undefined
  }
}

export async function copilotReplay(input: CopilotReplayInput): Promise<ChatEvent[]> {
  const { summary } = input
  if (!summary.copilotSessionId) throw new Error(NO_COPILOT_SESSION)
  const source = await copilotEventsSource({ summary, account: input.account, archiveRoot: input.archiveRoot })
  if (!source) throw new Error(NO_COPILOT_COPY)
  const events: CopilotEvent[] = []
  for await (const raw of readLines(source.path)) {
    if (raw.length === 0 || (BINARY_ASSET.test(raw) && !IMAGE_ASSET.test(raw))) continue
    const event = copilotEventLine(raw)
    if (event) events.push(event)
  }
  // Slice 85a (B6.1, P6, P8): the pictures of the file are shown from Claunes' own folder, and one that is missing there is written once. Nothing is
  // written into the Copilot home or the archive.
  const root = paths.copilotPictures(summary.accountId ?? '')
  const pictures = createCopilotPictures({ dir: () => (summary.accountId && SESSION_DIR.test(summary.accountId) ? copilotPictureDir(root, summary.copilotSessionId) : null), root })
  return limitEvents(historyEvents(events, { model: summary.model ?? null, maxEvents: Infinity, pictures }), input.limits)
}
