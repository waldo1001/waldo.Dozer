import type { Profile, SessionStatus, SessionSummary } from '../../../shared/contracts'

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

/** Slice 92: a finished turn nobody has read yet (idle + unread) is blue; every other status ignores `unread`. */
export function statusBadge(status: SessionStatus, unread = false): string {
  return status === 'idle' && unread ? '🔵' : BADGES[status]
}

/** Slice 92: the row tooltip, `idle (unread)` as the Spaces rows always said it. */
export function statusTitle(s: Pick<SessionSummary, 'status' | 'unread'>): string {
  return `${s.status}${s.unread ? ' (unread)' : ''}`
}

export function projectName(path: string): string {
  const parts = path.split('/').filter((part) => part.length > 0)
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
