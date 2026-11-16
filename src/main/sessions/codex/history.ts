import type { ChatEvent } from '../../../shared/contracts'
import type { PictureRecorder } from './pictures'
import { translateItem, type CodexItem, type Turn } from './translate'

/**
 * Slice 68b, B8 (P6): the earlier conversation of a reopened Codex session, rebuilt from the turns `thread/resume` answers. Pure.
 * Codex's own transcript is the record, read through the pinned binary (decision 638; the raw files are also copied into the archive as a backup, decision 808, slice 77).
 */
export const OLDER_NOTICE = 'Older messages of this Codex session are not shown.'
export const HISTORY_TURNS = 30

/** An item as `thread/resume` sends it: the wire type of translate.ts plus the times of the item. */
type HistoryItem = CodexItem & { startedAtMs?: number; completedAtMs?: number }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** B8.2: the text inputs of a user message joined, a picture as `[image]`. */
function userText(item: HistoryItem): string {
  const parts: string[] = []
  for (const part of item.content ?? []) {
    if (!isObject(part)) continue
    if (part['type'] === 'text' && typeof part['text'] === 'string') parts.push(part['text'])
    else if (part['type'] === 'localImage' || part['type'] === 'image') parts.push('[image]')
  }
  return parts.join('\n\n')
}

const atOf = (item: HistoryItem, fallback: string): string => {
  const ms = typeof item.completedAtMs === 'number' ? item.completedAtMs : item.startedAtMs
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : fallback
}

/**
 * `turns` oldest first. A user message becomes `user_message`; every other item goes through the same `translateItem` as live, its
 * `started` events and then its `completed` ones. `hasOlder` (the page had a next cursor) puts the notice in front.
 */
export function historyEvents(turns: Turn[], hasOlder: boolean, ctx: { model: string | null; now?: () => Date; pictures?: PictureRecorder }): ChatEvent[] {
  const fallback = (ctx.now?.() ?? new Date(0)).toISOString()
  const events: ChatEvent[] = []
  if (hasOlder) events.push({ type: 'notice', level: 'info', text: OLDER_NOTICE, at: fallback })
  for (const turn of turns) {
    for (const raw of turn.items ?? []) {
      const item = raw as HistoryItem
      const at = atOf(item, fallback)
      if (item.type === 'userMessage') {
        const text = userText(item)
        if (text !== '') events.push({ type: 'user_message', id: item.id, text, attachments: [], at })
        continue
      }
      const itemCtx = { model: ctx.model, at, ...(ctx.pictures ? { pictures: ctx.pictures } : {}) }
      events.push(...translateItem(item, 'started', itemCtx), ...translateItem(item, 'completed', itemCtx))
    }
  }
  return events
}
