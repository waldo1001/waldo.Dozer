import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ArchiveHit, ArchiveProgress, ChatEvent, CleanupOffer, Profile } from '../../../shared/contracts'
import { ChatPane } from '../chat/ChatPane'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { projectName } from '../overview/sessionTree'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { EMPTY_FORM, EMPTY_RESULT_NOTE, EXPORT_SECRETS_NOTE, buildQuery, progressLine, resumeState, snippetParts, type SearchForm } from './model'
import './archive.css'

const NOOP = (): void => undefined

/** Sidebar entry (top area) that opens the browser. */
export function ArchiveEntry(): React.JSX.Element {
  const { state, select } = useShell()
  const selected = state.route.kind === 'archive'
  return (
    <div className="ar-entry">
      <button className={selected ? 'ar-entry-button selected' : 'ar-entry-button'} onClick={() => select({ kind: 'archive' })} aria-current={selected ? 'page' : undefined}>
        Archive
      </button>
    </div>
  )
}

function Snippet({ text }: { text: string }): React.JSX.Element {
  return (
    <span className="ar-snippet">
      {snippetParts(text).map((part, index) => (part.mark ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>))}
    </span>
  )
}

function dateText(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

/** The calm line at the top: importing / indexing progress, from `archive.status()` and `archive:progress`. No toast. */
function useProgressLine(): string | null {
  const [progress, setProgress] = useState<ArchiveProgress | null>(null)
  useEffect(() => {
    let live = true
    const off = api.on('archive:progress', (next) => setProgress(next))
    void api.archive.status().then((status) => {
      // An event that arrived first is newer than this answer.
      if (live) setProgress((current) => current ?? status)
    }).catch(() => undefined)
    return () => {
      live = false
      off()
    }
  }, [])
  return progressLine(progress)
}

function CleanupCard({ offer, onDone }: { offer: CleanupOffer; onDone: () => void }): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: 'apply' | 'dismiss'): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      if (action === 'apply') await api.archive.applyCleanup(offer.profileId)
      else await api.archive.dismissCleanup(offer.profileId)
      onDone()
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }
  return (
    <div className="ar-cleanup" role="region" aria-label={`Keep sessions longer for ${offer.profileName}`}>
      <div className="ar-cleanup-text">
        <strong>Keep {offer.profileName} sessions resumable for a year?</strong>
        <span className="muted small">
          {offer.currentDays === null ? 'Claude Code deletes transcripts after 30 days by default (cleanupPeriodDays is not set).' : `cleanupPeriodDays is ${offer.currentDays} now.`}{' '}
          Setting it to {offer.proposedDays} changes one line in <code>{offer.configDir}/settings.json</code>. The archive keeps its copy either way.
        </span>
        {error && <span className="bad-text small">{error}</span>}
      </div>
      <div className="ar-cleanup-actions">
        <button className="ov-button primary" disabled={busy} onClick={() => void run('apply')}>
          Apply
        </button>
        <button className="ov-button" disabled={busy} onClick={() => void run('dismiss')}>
          No thanks
        </button>
      </div>
    </div>
  )
}

function useOffers(): { offers: CleanupOffer[]; reload: () => void } {
  const [offers, setOffers] = useState<CleanupOffer[]>([])
  const reload = useCallback(() => {
    void api.archive.cleanupOffers().then(setOffers).catch(() => setOffers([]))
  }, [])
  useEffect(reload, [reload])
  return { offers, reload }
}

interface DetailProps {
  hit: ArchiveHit
  profile: Profile | undefined
}

function Detail({ hit, profile }: DetailProps): React.JSX.Element {
  const { profiles, summaries, selectSession } = useOverview()
  const [events, setEvents] = useState<ChatEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    setEvents(null)
    setError(null)
    setNotice(null)
    setMessage('')
    api.archive.replay(hit.sessionId).then(
      (list) => live && setEvents(list),
      (e) => live && setError(friendlyError(e))
    )
    return () => {
      live = false
    }
  }, [hit.sessionId])

  const resume = resumeState(hit, profiles, summaries)

  async function startResume(): Promise<void> {
    if (resume.kind !== 'enabled' || message.trim() === '') return
    setBusy(true)
    setError(null)
    try {
      const summary = await api.sessions.start({ profileId: resume.profileId, projectPath: hit.projectPath, firstMessage: message.trim(), resumeSessionId: hit.sessionId })
      selectSession(summary.id)
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }

  async function exportIt(): Promise<void> {
    setError(null)
    setNotice(null)
    try {
      const result = await api.archive.saveExport(hit.sessionId)
      if (result.saved) setNotice(`Saved to ${result.path}. ${EXPORT_SECRETS_NOTE}`)
    } catch (e) {
      setError(friendlyError(e))
    }
  }

  return (
    <div className="ar-detail">
      <header className="ar-detail-head">
        <div className="ar-detail-title">
          <div className="ar-title">{hit.title || 'Untitled'}</div>
          <div className="muted small">
            <span className="ar-dot" style={{ background: profile?.color ?? '#8a8780' }} aria-hidden /> {profile?.name ?? 'Unknown profile'} ·{' '}
            <span title={hit.projectPath}>{projectName(hit.projectPath)}</span> · {dateText(hit.startedAt)} · {hit.turns} turn{hit.turns === 1 ? '' : 's'}
            {hit.attribution === 'mixed' && (
              <span className="ar-badge" title="Imported from before Claunes existed; the transcript comes from this config dir, but it may have been written under either account (decision 30).">
                mixed account
              </span>
            )}
          </div>
        </div>
        <button className="ov-button" onClick={() => void exportIt()}>
          Export Markdown
        </button>
        {resume.kind === 'open' && (
          <button className="ov-button primary" onClick={() => selectSession(resume.sessionId)}>
            Open session
          </button>
        )}
      </header>
      {resume.kind !== 'open' && (
        <form
          className="ar-resume"
          onSubmit={(e) => {
            e.preventDefault()
            void startResume()
          }}
        >
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={resume.kind === 'enabled' ? `Resume as ${profile?.name ?? 'this profile'}: your next message` : 'Resume is not available'}
            disabled={resume.kind !== 'enabled' || busy}
            aria-label="Message to resume with"
          />
          <button className="ov-button primary" type="submit" disabled={resume.kind !== 'enabled' || busy || message.trim() === ''} title={resume.kind === 'disabled' ? resume.reason : undefined}>
            Resume
          </button>
          {resume.kind === 'disabled' && <span className="muted small ar-reason">{resume.reason}</span>}
        </form>
      )}
      {error && (
        <div className="sv-error" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {notice && (
        <div className="ar-notice small" role="status" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
      <div className="ar-replay">
        {events === null && !error ? <p className="muted ar-pad">Loading the transcript…</p> : null}
        {events !== null && <ChatPane key={hit.sessionId} events={events} readOnly onSend={NOOP} onAnswer={NOOP} onStop={NOOP} />}
      </div>
    </div>
  )
}

export function ArchiveBrowser(): React.JSX.Element {
  const { profiles } = useOverview()
  const [form, setForm] = useState<SearchForm>(EMPTY_FORM)
  const [hits, setHits] = useState<ArchiveHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [recent, setRecent] = useState<string[]>([])
  const progress = useProgressLine()
  const { offers, reload } = useOffers()
  const sequence = useRef(0)

  useEffect(() => {
    void api.sessions.recentProjects().then(setRecent).catch(() => undefined)
  }, [])

  const text = form.text.trim()
  useEffect(() => {
    if (text === '') {
      setHits(null)
      setError(null)
      return
    }
    const mine = ++sequence.current
    const timer = setTimeout(() => {
      setSearching(true)
      api.archive.search(buildQuery(form)).then(
        (list) => {
          if (mine !== sequence.current) return
          setHits(list)
          setError(null)
          setSearching(false)
        },
        (e) => {
          if (mine !== sequence.current) return
          setError(friendlyError(e))
          setSearching(false)
        }
      )
    }, 250)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.text, form.profileId, form.projectPath, form.from, form.to])

  const projects = useMemo(() => {
    const all = new Set(recent)
    for (const hit of hits ?? []) all.add(hit.projectPath)
    if (form.projectPath) all.add(form.projectPath)
    return [...all].sort((a, b) => projectName(a).localeCompare(projectName(b)))
  }, [recent, hits, form.projectPath])

  const selected = hits?.find((h) => h.sessionId === selectedId) ?? null
  const profileOf = (id: string | null): Profile | undefined => profiles.find((p) => p.id === id)
  const set = (patch: Partial<SearchForm>): void => setForm((current) => ({ ...current, ...patch }))

  return (
    <div className="ar-browser">
      <div className="ar-top">
        <div className="ar-heading">
          <h1>Archive</h1>
          {progress && (
            <span className="ar-progress muted small" role="status">
              {progress}
            </span>
          )}
        </div>
        {offers.map((offer) => (
          <CleanupCard key={offer.profileId} offer={offer} onDone={reload} />
        ))}
        <form className="ar-search" onSubmit={(e) => e.preventDefault()}>
          <input className="ar-query" type="search" autoFocus placeholder="Search every session, tool output included" value={form.text} onChange={(e) => set({ text: e.target.value })} aria-label="Search the archive" />
          <select value={form.profileId} onChange={(e) => set({ profileId: e.target.value })} aria-label="Profile">
            <option value="">All profiles</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={form.projectPath} onChange={(e) => set({ projectPath: e.target.value })} aria-label="Project">
            <option value="">All projects</option>
            {projects.map((path) => (
              <option key={path} value={path} title={path}>
                {projectName(path)}
              </option>
            ))}
          </select>
          <input type="date" value={form.from} max={form.to || undefined} onChange={(e) => set({ from: e.target.value })} aria-label="From date" />
          <input type="date" value={form.to} min={form.from || undefined} onChange={(e) => set({ to: e.target.value })} aria-label="To date" />
        </form>
      </div>
      <div className="ar-body">
        <ul className="ar-list" aria-label="Results">
          {error && <li className="ar-pad bad-text small">{error}</li>}
          {hits === null && !error && <li className="ar-pad muted small">Type to search. Sessions from every profile and from before Claunes are included.</li>}
          {hits !== null && hits.length === 0 && !searching && (
            <li className="ar-pad muted small">
              No sessions match. {EMPTY_RESULT_NOTE}
            </li>
          )}
          {hits?.map((hit) => {
            const profile = profileOf(hit.profileId)
            return (
              <li key={hit.sessionId}>
                <button className={hit.sessionId === selectedId ? 'ar-hit selected' : 'ar-hit'} onClick={() => setSelectedId(hit.sessionId)}>
                  <span className="ar-hit-title">{hit.title || 'Untitled'}</span>
                  <span className="ar-hit-meta muted small">
                    <span className="ar-dot" style={{ background: profile?.color ?? '#8a8780' }} aria-hidden /> {profile?.name ?? 'Unknown profile'} · {projectName(hit.projectPath)} · {dateText(hit.startedAt)}
                  </span>
                  <Snippet text={hit.snippet} />
                </button>
              </li>
            )
          })}
        </ul>
        <div className="ar-pane">
          {selected ? <Detail key={selected.sessionId} hit={selected} profile={profileOf(selected.profileId)} /> : <p className="muted ar-pad">Pick a session to read it. Replays are read-only.</p>}
        </div>
      </div>
    </div>
  )
}
