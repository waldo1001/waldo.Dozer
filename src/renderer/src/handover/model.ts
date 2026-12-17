import type { Account, HandoverPreview, HandoverTarget, ProfileId, SessionId, SessionSummary, UsageLimit } from '../../../shared/contracts'
import { isCodexAccount, isLocalAccount } from '../../../shared/provider'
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

/**
 * Slice 84b (B6.2): a Copilot conversation cannot be moved between accounts, so the dialog says it goes as text with the first message
 * on the other account. Same shape as `sizeLine`: no size part when `transcriptBytes` is null.
 */
export function copilotSizeLine(transcriptBytes: HandoverPreview['transcriptBytes'], chat = false): string {
  const size = transcriptBytes === null ? '' : ` (${formatBytes(transcriptBytes)} on disk)`
  if (chat) return `The chat${size} goes to the Copilot account you pick as text with your first message there, in a new chat. Copilot cannot move a chat between accounts. This chat stays as it is and is marked Done.`
  return `The conversation${size} goes to the Copilot account you pick as text with your first message there, in a new session. Copilot cannot move a session between accounts. This session stays as it is and is marked Done.`
}

/** Slice 84b (B6.2): the dialog's archive line, warning, empty-list text and busy button; today's texts for a Claude conversation, Copilot's own otherwise. */
export function dialogTexts(copilot: boolean, _chat: boolean): { archiveLine: string; warning: string; noTargets: string; busy: string } {
  if (copilot) {
    return {
      archiveLine: 'The account no longer has this conversation; the archive copy is used.',
      warning: 'Your first message there carries the earlier conversation: up to 120,000 characters, the newest part when it is longer, tool results shortened. It costs more than a normal message.',
      noTargets: 'No other Copilot account is logged in. Log in to another Copilot account first.',
      busy: 'Starting…'
    }
  }
  return {
    archiveLine: 'The account no longer has the transcript; the archive copy is used.',
    warning: 'The first message on the other account re-reads the whole conversation without the prompt cache. That uses more of its usage than a normal turn; for a long session, much more.',
    noTargets: 'No other account is logged in. Log in to another account first.',
    busy: 'Copying…'
  }
}

/** Slice 84b (B6.1): the header button shows for a session started in Claunes, except on a Codex account (Claude and Copilot continue on another account). Slice 152e (E6, P24): never for the Claunes Assistant. */
export function handoverShown(summary: SessionSummary, account: Pick<Account, 'provider'> | undefined): boolean {
  return summary.origin === 'claunes' && summary.assistant !== true && !isCodexAccount(account)
}

/**
 * Slice 186e (B8.12, P27, P28): the paragraphs of the dialog's warning for the chosen target. A local target says what its context window means
 * (today's text is about usage, which is not true there); a Claude account after a local source adds that the whole conversation goes to Anthropic;
 * every other case, and no target chosen yet, is today's text (`today`, from `dialogTexts`).
 */
export function targetWarning(source: Account | undefined, target: Account | undefined, chat: boolean, today: string): string[] {
  if (!target) return [today]
  if (isLocalAccount(target)) {
    if (!target.local) return [today]
    return [`${target.label} runs a local model with a context window of ${target.local.contextWindow.toLocaleString('en-US')} tokens. A long conversation may not fit. This ${chat ? 'chat' : 'session'} stays as it is.`]
  }
  if (isLocalAccount(source) && !isCodexAccount(target)) return [today, 'The whole conversation goes to Anthropic with your first message there.']
  return [today]
}
