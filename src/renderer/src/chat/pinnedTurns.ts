// Slice 52: the pinned prompt. Pure helpers; the React side is in PinnedPrompt.tsx (this file is not named pinnedPrompt.ts: macOS resolves that to PinnedPrompt.tsx's twin, see P12).
import { describeAttachment } from './attachments'
import type { ChatItem } from './model'

export type UserItem = Extract<ChatItem, { kind: 'user' }>

export interface TurnGroup {
  /** 'lead' | `turn:${user.id}` */
  key: string
  /** null only for the leading group */
  user: UserItem | null
  /** The items after the user item (all items for the leading group). */
  items: ChatItem[]
}

/** B1: a group starts at each user item and holds every item up to the next one; items before the first user item form `lead`. */
export function groupTurns(items: ChatItem[]): TurnGroup[] {
  const groups: TurnGroup[] = []
  for (const item of items) {
    if (item.kind === 'user') {
      groups.push({ key: `turn:${item.id}`, user: item, items: [] })
      continue
    }
    let last = groups[groups.length - 1]
    if (!last) {
      last = { key: 'lead', user: null, items: [] }
      groups.push(last)
    }
    last.items.push(item)
  }
  return groups
}

/** B3: whitespace collapsed to single spaces; with no text, the attachment names (files first), muted by the caller. */
export function pinnedText(item: UserItem): { text: string; filesOnly: boolean } {
  const text = item.text.replace(/\s+/g, ' ').trim()
  if (text) return { text, filesOnly: false }
  const names = [...(item.files ?? []).map((file) => file.name), ...item.attachments.map((url) => describeAttachment(url).label)].join(', ')
  return names ? { text: names, filesOnly: true } : { text: '', filesOnly: false }
}
