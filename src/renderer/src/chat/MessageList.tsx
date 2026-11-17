import { useContext, useLayoutEffect, useRef } from 'react'
import type { PermissionAnswer } from '../../../shared/contracts'
import { AssistantMessage } from './AssistantMessage'
import { describeAttachment } from './attachments'
import { FIXTURE_DRAFT_KEY } from './drafts'
import { formatBytes, formatCost, formatDuration } from './format'
import { KindIcon } from './KindIcon'
import type { ChatItem, ChatView } from './model'
import { CodexPicture } from './codex/CodexPicture'
import { CodexPermissionCard } from './codex/CodexPermissionCard'
import { isCodexApproval } from './codex/codexCardView'
import { CopilotPermissionCard } from './copilot/CopilotPermissionCard'
import { isCopilotApproval } from './copilot/copilotCardView'
import { PermissionCard } from './PermissionCard'
import { TurnGroupView } from './PinnedPrompt'
import { groupTurns } from './pinnedTurns'
import { PlanCard } from './pickers/PlanCard'
import { QuestionCard } from './QuestionCard'
import { ThemeBackdrop } from '../theme/ThemeBackdrop'
import { ToolJumpContext } from './toolJump'
import { UserText } from './UserText'
import { NestedMessage } from '../nested/NestedMessage'

interface Props {
  view: ChatView
  readOnly: boolean
  /** Slice 75b: the session whose pictures a card may ask for; undefined for a view without one, and fixtures get null through the fixture key (FIXTURE_DRAFT_KEY). Slice 77b: a replay (readOnly) with an id asks too (the archive view of a Codex session) but never offers "Use in next message". */
  sessionId?: string
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
}

const NEAR_BOTTOM = 96

function ItemView({ item, view, readOnly, sessionId, onAnswer }: Props & { item: ChatItem }): React.JSX.Element | null {
  const live = view.status === 'working' || view.status === 'waiting'
  switch (item.kind) {
    case 'user':
      if (item.from) return <NestedMessage from={item.from} text={item.text} />
      return (
        <div className="user-message">
          {(item.files?.length ?? 0) + item.attachments.length > 0 && (
            <ul className="attachment-chips">
              {(item.files ?? []).map((file, index) => (
                <li key={`f${index}`} className="chip" title={file.delivery === 'path' ? 'Sent as a path Claude can read' : file.name}>
                  <KindIcon kind={file.kind} />
                  <span className="chip-name">{file.name}</span>
                  {file.size > 0 && <span className="chip-size">{formatBytes(file.size)}</span>}
                </li>
              ))}
              {item.attachments.map((url, index) => {
                const info = describeAttachment(url)
                return (
                  <li key={index} className="chip">
                    <span className="chip-name">{info.label}</span>
                    <span className="chip-size">{formatBytes(info.bytes)}</span>
                  </li>
                )
              })}
            </ul>
          )}
          {item.text && <UserText text={item.text} />}
        </div>
      )
    case 'assistant':
      return <AssistantMessage item={item} live={live} />
    case 'permission': {
      const active = live
      return item.request.toolName === 'AskUserQuestion' ? (
        <QuestionCard request={item.request} answer={item.answer} active={active} readOnly={readOnly} onAnswer={onAnswer} />
      ) : item.request.toolName === 'ExitPlanMode' ? (
        <PlanCard request={item.request} answer={item.answer} items={view.items} active={active} readOnly={readOnly} onAnswer={onAnswer} />
      ) : isCodexApproval(item.request.toolName) ? (
        <CodexPermissionCard request={item.request} answer={item.answer} active={active} readOnly={readOnly} onAnswer={onAnswer} />
      ) : isCopilotApproval(item.request.toolName) ? (
        <CopilotPermissionCard request={item.request} answer={item.answer} active={active} readOnly={readOnly} onAnswer={onAnswer} />
      ) : (
        <PermissionCard request={item.request} answer={item.answer} active={active} readOnly={readOnly} onAnswer={onAnswer} />
      )
    }
    case 'notice':
      return <div className={`notice ${item.level}`}>{item.text}</div>
    case 'compacted':
      return <div className="compacted-divider">Context compacted</div>
    case 'picture':
      return <CodexPicture item={item} sessionId={sessionId === FIXTURE_DRAFT_KEY ? null : (sessionId ?? null)} replay={readOnly} />
    case 'turn': {
      const parts = [formatDuration(item.durationMs), formatCost(item.costUsd)].filter(Boolean).join(' · ')
      return (
        <div className={`turn ${item.success ? 'success' : 'failure'}`}>
          {item.success ? parts : `Turn failed${item.errors.length ? `: ${item.errors.join('; ')}` : ''}`}
        </div>
      )
    }
  }
}

/** Scrolls to the newest content unless the user scrolled up to read. */
export function MessageList({ view, readOnly, sessionId, onAnswer }: Props): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)
  const jump = useContext(ToolJumpContext)
  const indexOf = new Map(view.items.map((item, index) => [item, index]))

  // Slice 17c, T11: a jump leaves the bottom. Declared before the effect below, so in the same commit `stuck` is already false when that one runs.
  useLayoutEffect(() => {
    if (jump) stuck.current = false
  }, [jump])
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stuck.current) el.scrollTop = el.scrollHeight
  })

  return (
    <div className="chat-scroll-host">
      <ThemeBackdrop place={view.items.length === 0 ? 'empty' : 'chat'} />
      <div
        className="chat-scroll"
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget
          stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
        }}
      >
        <div className="chat-column">
          {view.items.length === 0 && <div className="chat-empty">Nothing here yet.</div>}
          {groupTurns(view.items).map((group) => {
            // Keys stay those of the flat list: the index is the item's index in view.items (slice 52).
            const render = (item: ChatItem): React.ReactNode => (
              <ItemView key={itemKey(item, indexOf.get(item) ?? 0)} item={item} view={view} readOnly={readOnly} sessionId={sessionId} onAnswer={onAnswer} />
            )
            return group.user ? (
              <TurnGroupView key={group.key} group={{ ...group, user: group.user }} scroller={scroller} renderItem={render} />
            ) : (
              group.items.map(render)
            )
          })}
        </div>
      </div>
    </div>
  )
}

function itemKey(item: ChatItem, index: number): string {
  switch (item.kind) {
    case 'user':
      return 'u:' + item.id
    case 'assistant':
      return 'a:' + item.messageId
    case 'permission':
      return 'p:' + item.request.id
    default:
      return `${item.kind}:${index}`
  }
}
