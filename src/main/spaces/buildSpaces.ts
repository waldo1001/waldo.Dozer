import type { IsoDate, Profile, SessionSummary, Space } from '../../shared/contracts'
import { folderName } from '../../shared/folderName'
import type { FolderClass } from './folderClass'

/** Decision 78: the done and history group of a space is bounded; `historyCount` still reports the total. */
export const HISTORY_LIMIT = 50

/** The slice of a projects row that spaces need (`ProjectRecord`). */
export interface SpaceProject {
  path: string
  /** `''` for a row that only holds a hide flag: not activity. */
  lastUsedAt: IsoDate
  lastProfileId: string | null
  hiddenAt: IsoDate | null
  /** Decision 88. */
  defaultProfileId: string | null
  /** Slice 90: a removed space is never listed, whatever kept it. */
  removedAt: IsoDate | null
  /** Slice 102: optional so older fixtures stay valid; absent means not a favorite. */
  favoriteAt?: IsoDate | null
}

/** Decision 102 (refines 77): spaces with an open session (`active.length > 0`) first; inside each group newest activity first, then name, then path. */
export function compareSpaces(a: Pick<Space, 'active' | 'lastActivityAt' | 'name' | 'path'>, b: Pick<Space, 'active' | 'lastActivityAt' | 'name' | 'path'>): number {
  const openA = a.active.length > 0
  const openB = b.active.length > 0
  if (openA !== openB) return openA ? -1 : 1
  if (a.lastActivityAt !== b.lastActivityAt) return a.lastActivityAt < b.lastActivityAt ? 1 : -1
  return a.name.localeCompare(b.name) || a.path.localeCompare(b.path)
}

/** The newest of a session's start and end. ISO strings compare as text. */
function activityOf(s: Pick<SessionSummary, 'startedAt' | 'endedAt'>): IsoDate {
  return s.endedAt !== null && s.endedAt > s.startedAt ? s.endedAt : s.startedAt
}

const newestFirst = (a: SessionSummary, b: SessionSummary): number => {
  const x = activityOf(a)
  const y = activityOf(b)
  return x < y ? 1 : x > y ? -1 : a.id < b.id ? -1 : 1
}

/**
 * Spaces (decisions 77, 78, 102, 112): one per distinct project path that qualifies, open spaces (at least one live Dozer
 * session) first, then newest activity, then name, then path. Live Dozer sessions are `active`; done ones and everything
 * from outside Dozer form the bounded `done` group. The remembered profile is the stored one, else the newest Dozer
 * session's, and null once that profile is deleted or unknown. The pinned profile (decision 88) is the stored one only, with
 * the same liveness filter; it never falls back to anything.
 *
 * Slice 45 (B9, decision 337): `options.isChat` names the chat folder; a path it accepts is skipped in both loops, so it is never a space.
 *
 * Slice 210 (B4): `options.isOperatorHome` names the folders of operators; it is applied wherever `isChat` is, and to the parent of a worktree, so
 * an operator's folder is never a space and never returns as the parent of a worktree.
 *
 * Decision draft of slice 30: a space is a repo root or a folder Dozer started in; Claude worktrees roll up into the parent.
 * `options.classify` decides what a folder is (absent: every path is a repo, so only grouping is tested).
 */
export function buildSpaces(
  sessions: readonly SessionSummary[],
  projects: readonly SpaceProject[],
  profiles: readonly Pick<Profile, 'id' | 'deletedAt'>[],
  options: { historyLimit?: number; classify?: (path: string) => FolderClass; isChat?: (path: string) => boolean; isOperatorHome?: (path: string) => boolean } = {}
): Space[] {
  const limit = options.historyLimit ?? HISTORY_LIMIT
  const classifyRaw = options.classify ?? ((): FolderClass => ({ kind: 'repo' }))
  const memo = new Map<string, FolderClass>()
  const classify = (path: string): FolderClass => {
    let kind = memo.get(path)
    if (kind === undefined) {
      kind = classifyRaw(path)
      memo.set(path, kind)
    }
    return kind
  }
  const liveProfiles = new Set(profiles.filter((p) => p.deletedAt === null).map((p) => p.id))
  const byPath = new Map<string, SessionSummary[]>()
  const runIds = new Set(sessions.filter((s) => s.scheduleId).map((s) => s.id))
  for (const s of sessions) {
    if (s.projectPath === '') continue
    if (s.scheduleId) continue // slice 88b (B7.1): a scheduled run lives in the Scheduled section, never in a space
    if (s.parentSessionId && runIds.has(s.parentSessionId)) continue // slice 167a (B6.1): nor does a nested session of a run
    const key = s.projectPath.length > 1 ? s.projectPath.replace(/\/+$/, '') : s.projectPath
    if (options.isChat?.(key)) continue // slice 45, B9: the chat folder is never a space
    if (options.isOperatorHome?.(key)) continue // slice 210, B4: nor is an operator's folder
    const list = byPath.get(key)
    if (list) list.push(s)
    else byPath.set(key, [s])
  }
  const projectByPath = new Map<string, SpaceProject>()
  for (const p of projects) {
    if (p.path === '') continue
    const key = p.path.length > 1 ? p.path.replace(/\/+$/, '') : p.path
    if (options.isChat?.(key) || options.isOperatorHome?.(key)) continue
    projectByPath.set(key, p)
    if (!byPath.has(key)) byPath.set(key, [])
  }

  // B1: rule 2 first (a Dozer session or a row written by recordStart), then the classifier.
  const isRule2 = (path: string): boolean => (byPath.get(path) ?? []).some((s) => s.origin === 'dozer') || (projectByPath.get(path)?.lastUsedAt ?? '') !== ''
  const kept = new Set<string>()
  const worktrees: { path: string; parent: string }[] = []
  for (const [path, all] of byPath) {
    if (isRule2(path)) {
      kept.add(path)
      continue
    }
    const kind = classify(path)
    if (kind.kind === 'repo') kept.add(path)
    else if (kind.kind === 'worktree' && all.length > 0) worktrees.push({ path, parent: kind.parent })
  }

  // B4: a worktree with sessions joins its parent when the parent is a space, or a real repo (which then becomes one).
  const rolled = new Map<string, string[]>()
  for (const { path, parent } of worktrees) {
    if (options.isOperatorHome?.(parent)) continue // slice 210, B4.1: the parent of a worktree is an operator's folder: never a space
    if (!kept.has(parent) && !isRule2(parent) && classify(parent).kind !== 'repo') continue
    kept.add(parent)
    const list = rolled.get(parent)
    if (list) list.push(path)
    else rolled.set(parent, [path])
  }

  const spaces: Space[] = []
  for (const path of kept) {
    const project = projectByPath.get(path)
    if (project?.removedAt != null) continue // slice 90 (B3)
    const worktreePaths = (rolled.get(path) ?? []).sort((a, b) => a.localeCompare(b))
    const own = byPath.get(path) ?? []
    const ordered = [...own, ...worktreePaths.flatMap((w) => byPath.get(w) ?? [])].sort(newestFirst)
    // Slice 62 (B21, P15): a Done session with an open nested session stays in the open list until its last child is Done.
    const withOpenChild = new Set(ordered.flatMap((s) => (s.origin === 'dozer' && s.status !== 'done' && s.parentSessionId ? [s.parentSessionId] : [])))
    const isOpen = (s: SessionSummary): boolean => s.origin === 'dozer' && (s.status !== 'done' || withOpenChild.has(s.id))
    const active = ordered.filter(isOpen)
    const finished = ordered.filter((s) => !isOpen(s))
    const stored = project?.lastProfileId ?? null
    const candidate = stored ?? ordered.find((s) => s.origin === 'dozer' && s.profileId !== '')?.profileId ?? null
    const pin = project?.defaultProfileId ?? null
    const lastActivityAt = ordered[0] ? activityOf(ordered[0]) : (project?.lastUsedAt ?? '')
    spaces.push({
      path,
      name: folderName(path),
      lastActivityAt,
      lastProfileId: candidate !== null && liveProfiles.has(candidate) ? candidate : null,
      defaultProfileId: pin !== null && liveProfiles.has(pin) ? pin : null,
      active,
      done: finished.slice(0, limit),
      historyCount: finished.length,
      hidden: project?.hiddenAt != null,
      favorite: project?.favoriteAt != null && project?.hiddenAt == null,
      worktreePaths
    })
  }
  return spaces.sort(compareSpaces)
}
