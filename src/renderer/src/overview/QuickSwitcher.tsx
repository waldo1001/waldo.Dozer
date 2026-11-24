import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, AccountStatus, Profile, SessionSummary } from '../../../shared/contracts'
import { accountOfSummary, profileRowLabel, sessionSearchFields } from '../accounts/labels'
import { rankByQuery } from './fuzzy'
import { isChatPath } from '../../../shared/chat'
import { chatRowSub } from '../chats/model'
import { projectName, statusBadge } from './sessionTree'

export interface QuickSwitcherProps {
  sessions: SessionSummary[]
  profiles: Profile[]
  accounts: Account[]
  authByAccount: Record<string, AccountStatus>
  /** Slice 45b (B19): a chat's row reads `<account label> · Chat`. */
  chatFolder?: string
  onSelect(id: string): void
  onClose(): void
}

const MAX_RESULTS = 10

/** Cmd+K: fuzzy over title, project folder, profile name and account label (decision 26). Done sessions are not in the live tree, so not here. */
export function QuickSwitcher({ sessions, profiles, accounts, authByAccount, chatFolder = '', onSelect, onClose }: QuickSwitcherProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const profileOf = (id: string): Profile | undefined => profiles.find((p) => p.id === id)
  const accountOf = (s: SessionSummary): Account | undefined => accountOfSummary(s, profiles, accounts)
  const rowLabel = (s: SessionSummary): string => {
    const account = accountOf(s)
    return profileRowLabel({ name: profileOf(s.profileId)?.name ?? 'Unknown profile' }, account, account ? authByAccount[account.id] : null)
  }
  const results = useMemo(
    () =>
      rankByQuery(
        query,
        sessions.filter((s) => s.origin === 'claunes' && s.status !== 'done'),
        (s) => (isChatPath(s.projectPath, chatFolder) ? sessionSearchFields({ title: s.title, projectPath: 'Chat' }, undefined, accountOf(s)) : sessionSearchFields(s, profileOf(s.profileId), accountOf(s)))
      ).slice(0, MAX_RESULTS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, sessions, profiles, accounts, chatFolder]
  )
  const index = Math.min(active, Math.max(0, results.length - 1))

  return (
    <div className="ov-overlay" onMouseDown={onClose}>
      <div className="ov-dialog switcher" role="dialog" aria-label="Switch session" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="sw-input"
          placeholder="Switch to a session…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive(Math.min(index + 1, results.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive(Math.max(index - 1, 0))
            } else if (e.key === 'Enter' && results[index]) onSelect(results[index].id)
          }}
        />
        <div className="sw-results">
          {results.map((s, i) => (
            <button key={s.id} className={`sw-row${i === index ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => onSelect(s.id)}>
              <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
              <span className="sw-title">{s.title || 'Untitled'}</span>
              <span className="sw-sub">
                {isChatPath(s.projectPath, chatFolder) ? chatRowSub(s, accounts) : `${rowLabel(s)} · ${projectName(s.projectPath)}`}
              </span>
            </button>
          ))}
          {results.length === 0 && <p className="nm-empty">No session matches.</p>}
        </div>
      </div>
    </div>
  )
}
