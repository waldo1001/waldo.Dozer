import type { HandoverPreview, HandoverTarget, ProfileId, SessionId, SessionSummary, UsageLimit } from '../../../shared/contracts'
import { formatBytes, formatReset, limitLabel } from '../../../shared/usageLimit'

/** B18 (P2, 45c B24: `chat` words it for a chat): the header button works whenever the session has run and is not working, also before any rejection. */
export function handoverButtonState(s: SessionSummary, chat = false): { enabled: boolean; title: string } {
  if (s.status === 'working' || s.status === 'waiting') return { enabled: false, title: chat ? 'Stop the chat first' : 'Stop the session first' }
  if (s.started === false) return { enabled: false, title: 'Send a first message first' }
  return { enabled: true, title: chat ? 'Copy this chat to another account and continue there' : 'Copy this conversation to another account and continue there' }
}

/** B19: the newest session that continues `id` on another account (`continuedFromId === id`, by `startedAt`). */
export function successorOf(summaries: readonly SessionSummary[], id: SessionId): SessionSummary | undefined {
  let best: SessionSummary | undefined
  for (const s of summaries) {
    if (s.continuedFromId !== id) continue
    if (!best || s.startedAt > best.startedAt) best = s
  }
  return best
}

/** B20 (P3): the space's pinned profile when it is a target, else the first target; null when there is none. */
export function preselectTarget(targets: readonly HandoverTarget[], spacePin: ProfileId | null): ProfileId | null {
  if (spacePin !== null && targets.some((t) => t.profileId === spacePin)) return spacePin
  return targets[0]?.profileId ?? null
}

/** B17: the banner above the chat. */
export function bannerText(limit: UsageLimit, accountLabel: string, now: Date): string {
  const label = limitLabel(limit)
  return limit.resetsAt ? `Out of usage on ${accountLabel}: ${label}, resets ${formatReset(limit.resetsAt, now)}.` : `Out of usage on ${accountLabel}: ${label}.`
}

/** B21: the Needs me reason of a usage-limited session. */
export function usageReason(limit: UsageLimit, now: Date): string {
  return limit.resetsAt ? `out of usage · resets ${formatReset(limit.resetsAt, now)}` : 'out of usage'
}

/**
 * B20, first line of the dialog. `transcriptBytes` is the size on disk (an archive copy is gzipped), while the notice after
 * the copy shows the unzipped size, so the dialog says "on disk" and does not promise the two are equal (22a review, finding 5).
 */
export function sizeLine(transcriptBytes: HandoverPreview['transcriptBytes'], chat = false): string {
  const size = transcriptBytes === null ? '' : ` (${formatBytes(transcriptBytes)} on disk)`
  if (chat) return `The chat${size} is copied to the account you pick and continues there as a new chat. This chat stays as it is and is marked Done.`
  return `The conversation${size} is copied to the account you pick and continues there as a new session. This session stays as it is and is marked Done.`
}
