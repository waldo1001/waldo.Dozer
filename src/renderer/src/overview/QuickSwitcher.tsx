import { useEffect, useMemo, useRef, useState } from 'react'
import type { Profile, SessionSummary } from '../../../shared/contracts'
import { rankByQuery } from './fuzzy'
import { projectName, statusBadge } from './sessionTree'

export interface QuickSwitcherProps {
  sessions: SessionSummary[]
  profiles: Profile[]
  onSelect(id: string): void
  onClose(): void
}

const MAX_RESULTS = 10

/** Cmd+K: fuzzy over title, project folder and profile name (decision 26). Done sessions are not in the live tree, so not here. */
export function QuickSwitcher({ sessions, profiles, onSelect, onClose }: QuickSwitcherProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const profileName = (id: string): string => profiles.find((p) => p.id === id)?.name ?? ''
  const results = useMemo(
    () =>
      rankByQuery(
        query,
        sessions.filter((s) => s.origin === 'claunes' && s.status !== 'done'),
        (s) => [s.title, projectName(s.projectPath), profileName(s.profileId)]
      ).slice(0, MAX_RESULTS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, sessions, profiles]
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
              <span className="tr-badge">{statusBadge(s.status)}</span>
              <span className="sw-title">{s.title || 'Untitled'}</span>
              <span className="sw-sub">
                {projectName(s.projectPath)} · {profileName(s.profileId)}
              </span>
            </button>
          ))}
          {results.length === 0 && <p className="nm-empty">No session matches.</p>}
        </div>
      </div>
    </div>
  )
}
