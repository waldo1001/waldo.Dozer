import type { Profile, SessionStatus, SessionSummary } from '../../../shared/contracts'
import { isWindowsHost } from '../lib/hostPlatform'

export interface TreeProject {
  path: string
  name: string
  sessions: SessionSummary[]
}

export interface TreeProfile {
  profile: Profile
  projects: TreeProject[]
}

const BADGES: Record<SessionStatus, string> = { working: '🟢', waiting: '🟠', idle: '⚪', error: '🔴', interrupted: '⏸', done: '✅' }

/**
 * Slice 92: a finished turn nobody has read yet (idle + unread) is blue; every other status ignores `unread`.
 * Slice 98 (P3, P5): an idle session with a running task is green, ahead of blue; only `idle` is overridden.
 */
export function statusBadge(status: SessionStatus, unread = false, runningTasks = 0): string {
  if (status === 'idle' && runningTasks > 0) return '🟢'
  return status === 'idle' && unread ? '🔵' : BADGES[status]
}

/** Slice 98 (P4, P7, P11): ` · N task(s) running`, on an idle session only; empty otherwise. */
export function runningTasksSuffix(s: Pick<SessionSummary, 'status' | 'runningTasks'>): string {
  const n = s.runningTasks ?? 0
  if (s.status !== 'idle' || n <= 0) return ''
  return n === 1 ? ' · 1 task running' : ` · ${n} tasks running`
}

/** Slice 92: the row tooltip, `idle (unread)` as the Spaces rows always said it. Slice 98: plus the running-task suffix. */
export function statusTitle(s: Pick<SessionSummary, 'status' | 'unread' | 'runningTasks'>): string {
  return `${s.status}${s.unread ? ' (unread)' : ''}${runningTasksSuffix(s)}`
}

export function projectName(path: string, windows: boolean = isWindowsHost()): string {
  const parts = path.split(windows ? /[\\/]/ : '/').filter((part) => part.length > 0)
  return parts.length === 0 ? path : parts[parts.length - 1]!
}

function placeholderProfile(id: string): Profile {
  return {
    id,
    name: 'Unknown profile',
    color: '#8a8780',
    icon: '?',
    configDir: '',
    isDefault: false,
    shareFromId: null,
    sharedItems: [],
    defaultModel: null,
    defaultPermissionMode: 'default',
    telemetryEnabled: true,
    lastAccountEmail: null,
    lastAuthState: 'unknown',
    lastAuthCheckedAt: null,
    createdAt: '',
    deletedAt: null
  }
}

/**
 * Profile -> Project -> Session. Done sessions (decision 27) and sessions from outside Claunes (decision 28) are not
 * in the live tree; a project disappears when it has no sessions left. Every profile stays, so a new session is one click away.
 */
export function buildTree(summaries: readonly SessionSummary[], profiles: readonly Profile[]): TreeProfile[] {
  const visible = summaries.filter((s) => s.origin === 'claunes' && s.status !== 'done')
  const known = new Set(profiles.map((p) => p.id))
  const groups: Profile[] = [...profiles]
  for (const s of visible) {
    if (!known.has(s.profileId)) {
      known.add(s.profileId)
      groups.push(placeholderProfile(s.profileId))
    }
  }
  return groups.map((profile) => {
    const projects = new Map<string, SessionSummary[]>()
    for (const s of visible.filter((x) => x.profileId === profile.id)) {
      projects.set(s.projectPath, [...(projects.get(s.projectPath) ?? []), s])
    }
    return {
      profile,
      projects: [...projects.entries()]
        .map(([path, sessions]) => ({ path, name: projectName(path), sessions: sessions.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0)) }))
        .sort((a, b) => a.name.localeCompare(b.name))
    }
  })
}
