import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, AccountStatus, Profile, SessionSummary } from '../../../shared/contracts'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { accountOfSummary, profileRowLabel, sessionSearchFields } from '../accounts/labels'
import { rankByQuery } from './fuzzy'
import { isChatPath } from '../../../shared/chat'
import { chatRowSub } from '../chats/model'
import { switcherEntries, type ListEntry, type RemoteRef } from '../remote/inlineModel'
import { projectName, statusBadge } from './sessionTree'

export interface QuickSwitcherProps {
  sessions: SessionSummary[]
  profiles: Profile[]
  accounts: Account[]
  authByAccount: Record<string, AccountStatus>
  /** Slice 45b (B19): a chat's row reads `<account label> · Chat`. */
  chatFolder?: string
  /** Slice 128b (decision 1505): the open groups of the other Macs; their sessions are found too, labelled with their Mac. */
  remoteGroups?: RemoteOpenGroup[]
  /** A hit of another Mac opens inline. */
  onSelectRemote?(ref: RemoteRef, id: string): void
  onSelect(id: string): void
  onClose(): void
}

const MAX_RESULTS = 10

/** Cmd+K: fuzzy over title, project folder, profile name and account label (decision 26). Done sessions are not in the live tree, so not here. */
export function QuickSwitcher({ sessions, profiles, accounts, authByAccount, chatFolder = '', remoteGroups = [], onSelectRemote, onSelect, onClose }: QuickSwitcherProps): React.JSX.Element {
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
        switcherEntries(sessions, remoteGroups),
        ({ summary: s, remote }) =>
          // A session of another Mac has no profile or account here: the title, the folder and the Mac's name are what it is found by.
          remote ? [s.title, projectName(s.projectPath), remote.name] : isChatPath(s.projectPath, chatFolder) ? sessionSearchFields({ title: s.title, projectPath: 'Chat' }, undefined, accountOf(s)) : sessionSearchFields(s, profileOf(s.profileId), accountOf(s))
      ).slice(0, MAX_RESULTS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, sessions, remoteGroups, profiles, accounts, chatFolder]
  )
  const choose = (entry: ListEntry): void => (entry.remote && onSelectRemote ? onSelectRemote(entry.remote, entry.summary.id) : onSelect(entry.summary.id))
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
            } else if (e.key === 'Enter' && results[index]) choose(results[index])
          }}
        />
        <div className="sw-results">
          {results.map((entry, i) => {
            const s = entry.summary
            return (
              <button key={entry.remote ? `${entry.remote.hostId ?? 'this-mac'}:${s.id}` : s.id} className={`sw-row${i === index ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => choose(entry)}>
                <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                <span className="sw-title">{s.title || 'Untitled'}</span>
                {entry.remote && <span className="sw-host">{entry.remote.name}</span>}
                <span className="sw-sub">
                  {entry.remote ? projectName(s.projectPath) : isChatPath(s.projectPath, chatFolder) ? chatRowSub(s, accounts) : `${rowLabel(s)} · ${projectName(s.projectPath)}`}
                </span>
              </button>
            )
          })}
          {results.length === 0 && <p className="nm-empty">No session matches.</p>}
        </div>
      </div>
    </div>
  )
}
