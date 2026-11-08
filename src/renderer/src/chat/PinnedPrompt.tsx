// Slice 52: the pinned prompt. A 2-line copy of the user's message sticks to the top of the transcript once its bubble has scrolled off.
import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { ChatItem } from './model'
import { pinnedText, type TurnGroup, type UserItem } from './pinnedTurns'

/** True while the group's `.user-message` lies entirely above the scroller's visible top (B4). */
export function usePinned(group: RefObject<HTMLElement | null>, scroller: RefObject<HTMLElement | null>): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const root = scroller.current
    const bubble = group.current?.querySelector(':scope > .user-message') ?? null
    if (!root || !bubble) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]
        if (!entry) return
        const top = entry.rootBounds?.top
        setShown(!entry.isIntersecting && top !== undefined && entry.boundingClientRect.bottom <= top)
      },
      { root, threshold: 0 }
    )
    observer.observe(bubble)
    return () => observer.disconnect()
  }, [group, scroller])
  return shown
}

/** Presentational; `onClick` scrolls the bubble into view (B7). Not focusable, hidden from assistive tech (B8, P9, P11). */
export function PinnedPrompt({
  text,
  filesOnly,
  shown,
  onClick
}: {
  text: string
  filesOnly: boolean
  shown: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <div className="pinned-prompt" aria-hidden="true" data-shown={shown ? 'true' : 'false'}>
      <div className="pinned-prompt-strip" onClick={onClick}>
        <div className={filesOnly ? 'pinned-prompt-bubble files' : 'pinned-prompt-bubble'}>{text}</div>
      </div>
    </div>
  )
}

/** One turn: the section, its pin and its items (B2). `renderItem` is MessageList's ItemView call. */
export function TurnGroupView({
  group,
  scroller,
  renderItem
}: {
  group: TurnGroup & { user: UserItem }
  scroller: RefObject<HTMLDivElement | null>
  renderItem: (item: ChatItem) => React.ReactNode
}): React.JSX.Element {
  const section = useRef<HTMLElement>(null)
  const shown = usePinned(section, scroller)
  const pin = pinnedText(group.user)
  const jumpBack = (): void => {
    const bubble = section.current?.querySelector(':scope > .user-message')
    if (!bubble) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    bubble.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  }
  return (
    <section className="turn-group" ref={section}>
      {pin.text !== '' && <PinnedPrompt text={pin.text} filesOnly={pin.filesOnly} shown={shown} onClick={jumpBack} />}
      {renderItem(group.user)}
      {group.items.map((item) => renderItem(item))}
    </section>
  )
}
