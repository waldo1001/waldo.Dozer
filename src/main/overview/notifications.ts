import { readFileSync } from 'node:fs'
import type { SessionId, SessionSummary } from '../../shared/contracts'

/** Decision 23: configurable. There is no settings screen yet, so the switches come from an optional JSON file. */
export interface NotificationPrefs {
  enabled: boolean
  waiting: boolean
  finished: boolean
  error: boolean
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = { enabled: true, waiting: true, finished: true, error: true }

/** Reads `{ "enabled": bool, "waiting": bool, "finished": bool, "error": bool }`; anything else keeps the default. */
export function loadNotificationPrefs(file: string): NotificationPrefs {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_NOTIFICATION_PREFS }
    const prefs = { ...DEFAULT_NOTIFICATION_PREFS }
    for (const key of Object.keys(prefs) as Array<keyof NotificationPrefs>) {
      const value = (raw as Record<string, unknown>)[key]
      if (typeof value === 'boolean') prefs[key] = value
    }
    return prefs
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS }
  }
}

export type NotificationKind = 'waiting' | 'finished' | 'error'

export interface NotificationPlan {
  sessionId: SessionId
  kind: NotificationKind
  title: string
  body: string
  /** Decision 23: only "waiting" makes a sound. */
  silent: boolean
}

const busy = (s: SessionSummary['status']): boolean => s === 'working' || s === 'waiting'

/**
 * Pure decision of decision 23: waiting -> banner with sound; finished and error -> silent banner; nothing for the session
 * the renderer reports as viewed. Only a change INTO a state notifies, so a summary re-published unchanged is quiet.
 */
export function planNotification(
  previous: SessionSummary | undefined,
  next: SessionSummary,
  viewedId: SessionId | null,
  prefs: NotificationPrefs
): NotificationPlan | null {
  if (!prefs.enabled || next.origin !== 'claunes' || !previous || next.id === viewedId) return null
  const title = next.title || 'Claunes Agents'
  const plan = (kind: NotificationKind, body: string): NotificationPlan => ({ sessionId: next.id, kind, title, body, silent: kind !== 'waiting' })

  if (next.status === 'waiting' && previous.status !== 'waiting') {
    return prefs.waiting ? plan('waiting', next.waitingKind === 'question' ? 'Has a question for you' : 'Needs your permission') : null
  }
  if (next.status === 'idle' && previous.status === 'working' && next.unread) {
    // Slice 88b (B9.8): a run that reported news says what it found.
    return prefs.finished ? plan('finished', next.runSummary ? next.runSummary : 'Finished') : null
  }
  if (next.status === 'error' && busy(previous.status)) {
    return prefs.error ? plan('error', 'Stopped with an error') : null
  }
  return null
}
