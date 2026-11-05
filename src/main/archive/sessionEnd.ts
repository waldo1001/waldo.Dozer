import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { SessionId, SessionSummary } from '../../shared/contracts'
import { log } from '../platform/log'

/**
 * Decision 29, "plus at session end": a finished turn or a finished session copies its transcript right away instead of
 * waiting for the watcher's debounce. Fed with every published session summary (`onSessionSummary`), so the session
 * manager stays untouched; the copy itself is an injected callback (the archive handle's `copyNow`).
 * The same observer tells the importer when a session is streaming, so the background import pauses meanwhile.
 */

export interface SessionEndDeps {
  /** The transcript of this session under its profile's config dir, or undefined when it cannot be found. */
  transcriptPath(summary: SessionSummary): Promise<string | undefined> | string | undefined
  /** `ArchiveCopyHandle.copyNow`. */
  copyNow(sourcePath: string): Promise<void>
}

export interface SessionEndCopier {
  observe(summary: SessionSummary): void
  /** For `startArchiveCopy({ idle })`: true while no session is streaming a turn. */
  idle(): boolean
}

const BUSY: ReadonlySet<SessionSummary['status']> = new Set(['working', 'waiting'])

export function createSessionEndCopier(deps: SessionEndDeps): SessionEndCopier {
  const last = new Map<SessionId, SessionSummary['status']>()
  const working = new Set<SessionId>()

  const copy = async (summary: SessionSummary): Promise<void> => {
    try {
      const path = await deps.transcriptPath(summary)
      if (path) await deps.copyNow(path)
    } catch (error) {
      log('warn', 'archive', 'copy at session end failed, the watcher will catch up', { sessionId: summary.id, error: String(error) })
    }
  }

  return {
    observe: (summary) => {
      const previous = last.get(summary.id)
      last.set(summary.id, summary.status)
      if (summary.status === 'working') working.add(summary.id)
      else working.delete(summary.id)
      if (previous === undefined || previous === summary.status) return
      const turnEnded = BUSY.has(previous) && !BUSY.has(summary.status)
      const markedDone = summary.status === 'done'
      if (turnEnded || markedDone) void copy(summary)
    },
    idle: () => working.size === 0
  }
}

/** Claude Code's slug for a project folder: the path with `/` and `.` replaced by `-` (docs/SDK-FACTS.md). */
export function slugCandidates(projectPath: string): string[] {
  return [...new Set([projectPath.replace(/[/.]/g, '-'), projectPath.replace(/[^a-zA-Z0-9]/g, '-')])]
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await fs.stat(path)).isFile()
  } catch {
    return false
  }
}

/**
 * `<configDir>/projects/<slug>/<sessionId>.jsonl`. The slug rule is not specified, so the likely slugs are tried first
 * and the project folders are scanned for the session id as a fallback. Read-only.
 */
export async function findTranscript(configDir: string, projectPath: string, sessionId: SessionId): Promise<string | undefined> {
  const projects = join(configDir, 'projects')
  for (const slug of slugCandidates(projectPath)) {
    const candidate = join(projects, slug, `${sessionId}.jsonl`)
    if (await isFile(candidate)) return candidate
  }
  let folders: string[]
  try {
    folders = (await fs.readdir(projects, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return undefined
  }
  for (const folder of folders) {
    const candidate = join(projects, folder, `${sessionId}.jsonl`)
    if (await isFile(candidate)) return candidate
  }
  return undefined
}
