import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, ArchiveHit, ArchiveProgress, ChatEvent, Profile } from '../../../shared/contracts'
import { ChatPane } from '../chat/ChatPane'
import { api } from '../lib/api'
import { ProviderTag } from '../accounts/ProviderTag'
import { isAssistantHit } from '../assistant/model'
import { useOverview } from '../overview/OverviewProvider'
import { friendlyError } from '../shell/errors'
import { useShell } from '../shell/ShellProvider'
import { archiveFolderLabel, ASSISTANT_ONLY_NOTE, EMPTY_FORM, EMPTY_RESULT_NOTE, EXPORT_SECRETS_NOTE, buildQuery, hitAccount, hitAccountLabel, hitProfile, progressLine, resumeState, routeArchiveFilter, snippetParts, visibleHits, worktreesNote, type SearchForm } from './model'
import './archive.css'

const NOOP = (): void => undefined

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

export interface DetailProps {
  hit: ArchiveHit
  profile: Profile | undefined
  accountLabel: string
  /** A Dozer session without an archive copy (for example on the fake SDK) shows its live log instead of an error. */
  liveFallback?: boolean
}

/** Read-only replay of one archived session with Export and Resume (also used by a space's Done group). */
export function Detail({ hit, profile, accountLabel, liveFallback = false }: DetailProps): React.JSX.Element {
  const { profiles, accounts, summaries, selectSession, chatFolder } = useOverview()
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
      (e) => {
        if (!live) return
        if (!liveFallback) return setError(friendlyError(e))
        api.sessions.events(hit.sessionId).then(
          (list) => live && (list.length > 0 ? setEvents(list) : setError(friendlyError(e))),
          () => live && setError(friendlyError(e))
        )
      }
    )
    return () => {
      live = false
    }
  }, [hit.sessionId, liveFallback])

  const resume = resumeState(hit, profiles, accounts, summaries, chatFolder)

  async function startResume(): Promise<void> {
    if (resume.kind !== 'enabled' || message.trim() === '') return
    setBusy(true)
    setError(null)
    try {
      // Slice 45b (B20): a chat resumes as a chat on its account; it has no profile and no folder of its own.
      const summary = resume.chat
        ? await api.sessions.startChat({ accountId: resume.accountId, firstMessage: message.trim(), resumeSessionId: hit.sessionId })
        : await api.sessions.start({ profileId: resume.profileId, projectPath: hit.projectPath, firstMessage: message.trim(), resumeSessionId: hit.sessionId, accountId: resume.accountId })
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
            <span className="ar-dot" style={{ background: profile?.color ?? '#8a8780' }} aria-hidden /> {profile ? `${profile.name} · ` : ''}
            {accountLabel}
            <ProviderTag account={hitAccount(hit, accounts)} /> · <span title={hit.projectPath}>{archiveFolderLabel(hit.projectPath, chatFolder, isAssistantHit(hit, summaries))}</span> · {dateText(hit.startedAt)} · {hit.turns} turn{hit.turns === 1 ? '' : 's'}
            {hit.attribution === 'mixed' && (
              <span className="ar-badge" title="Imported from before Dozer existed; the transcript comes from this config dir, but it may have been written under either account (decision 30).">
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
            placeholder={resume.kind === 'enabled' ? (resume.chat ? `Resume as a chat on ${accountLabel}: your next message` : `Resume as ${profiles.find((p) => p.id === resume.profileId)?.name ?? 'this profile'}: your next message`) : 'Resume is not available'}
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
        {events !== null && <ChatPane key={hit.sessionId} draftKey={hit.sessionId} events={events} readOnly onSend={NOOP} onAnswer={NOOP} onStop={NOOP} />}
      </div>
    </div>
  )
}

export function ArchiveBrowser(): React.JSX.Element {
  const { profiles, accounts, summaries, chatFolder } = useOverview()
  const { state } = useShell()
  // A space's "Show all in Archive" opens the browser with the folder filter set and lists its sessions without a search text.
  const { projectPath: routeProject, alsoProjectPaths: routeAlsoPaths, assistantOnly: routeAssistantOnly } = routeArchiveFilter(state.route)
  // A new array on each render must not re-run the effect: compare the joined text.
  const routeAlso = routeAlsoPaths.join('\n')
  const [form, setForm] = useState<SearchForm>({ ...EMPTY_FORM, projectPath: routeProject, alsoProjectPaths: routeAlsoPaths, assistantOnly: routeAssistantOnly })
  useEffect(() => {
    if (routeProject !== '') setForm((current) => ({ ...current, projectPath: routeProject, alsoProjectPaths: routeAlso === '' ? [] : routeAlso.split('\n'), assistantOnly: routeAssistantOnly }))
  }, [routeProject, routeAlso, routeAssistantOnly])
  const [hits, setHits] = useState<ArchiveHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [recent, setRecent] = useState<string[]>([])
  const progress = useProgressLine()
  const sequence = useRef(0)

  useEffect(() => {
    void api.sessions.recentProjects().then(setRecent).catch(() => undefined)
  }, [])

  const text = form.text.trim()
  useEffect(() => {
    if (text === '' && form.projectPath === '') {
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
  }, [form.text, form.profileId, form.accountId, form.projectPath, form.alsoProjectPaths?.join('\n'), form.from, form.to])

  const projects = useMemo(() => {
    const all = new Set(recent)
    for (const hit of hits ?? []) all.add(hit.projectPath)
    if (form.projectPath) all.add(form.projectPath)
    return [...all].sort((a, b) => archiveFolderLabel(a, chatFolder).localeCompare(archiveFolderLabel(b, chatFolder)))
  }, [recent, hits, form.projectPath, chatFolder])

  // Slice 219a (B3.4): the filter of Dozer's link is applied to the hits; the Project select above keeps all of them.
  const shown = visibleHits(hits, form.assistantOnly, summaries)
  const selected = shown?.find((h) => h.sessionId === selectedId) ?? null
  const worktreeNote = worktreesNote(form.alsoProjectPaths?.length ?? 0)
  const set = (patch: Partial<SearchForm>): void => setForm((current) => ({ ...current, ...patch }))

  return (
    <div className="ar-browser">
      <div className="ar-top">
        <div className="ar-heading">
          <h1>Archive</h1>
          {form.assistantOnly === true && <span className="muted small">{ASSISTANT_ONLY_NOTE}</span>}
          {worktreeNote !== null && <span className="muted small">{worktreeNote}</span>}
          {progress && (
            <span className="ar-progress muted small" role="status">
              {progress}
            </span>
          )}
        </div>
        <form className="ar-search" onSubmit={(e) => e.preventDefault()}>
          <input className="ar-query" type="search" autoFocus placeholder="Search every session, tool output included" value={form.text} onChange={(e) => set({ text: e.target.value })} aria-label="Search the archive" />
          <select value={form.accountId} onChange={(e) => set({ accountId: e.target.value })} aria-label="Account">
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <select value={form.profileId} onChange={(e) => set({ profileId: e.target.value })} aria-label="Profile">
            <option value="">All profiles</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={form.projectPath} onChange={(e) => set({ projectPath: e.target.value, alsoProjectPaths: [], assistantOnly: false })} aria-label="Project">
            <option value="">All projects</option>
            {projects.map((path) => (
              <option key={path} value={path} title={path}>
                {archiveFolderLabel(path, chatFolder)}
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
          {hits === null && !error && <li className="ar-pad muted small">Type to search. Sessions from every account and from before Dozer are included.</li>}
          {shown !== null && shown.length === 0 && !searching && (
            <li className="ar-pad muted small">
              No sessions match. {EMPTY_RESULT_NOTE}
            </li>
          )}
          {shown?.map((hit) => {
            const profile = hitProfile(hit, profiles)
            return (
              <li key={hit.sessionId}>
                <button className={hit.sessionId === selectedId ? 'ar-hit selected' : 'ar-hit'} onClick={() => setSelectedId(hit.sessionId)}>
                  <span className="ar-hit-title">{hit.title || 'Untitled'}</span>
                  <span className="ar-hit-meta muted small">
                    <span className="ar-dot" style={{ background: profile?.color ?? '#8a8780' }} aria-hidden /> {profile ? `${profile.name} · ` : ''}{hitAccountLabel(hit, accounts)}
                    <ProviderTag account={hitAccount(hit, accounts)} /> · {archiveFolderLabel(hit.projectPath, chatFolder, isAssistantHit(hit, summaries))} · {dateText(hit.startedAt)}
                  </span>
                  <Snippet text={hit.snippet} />
                </button>
              </li>
            )
          })}
        </ul>
        <div className="ar-pane">
          {selected ? <Detail key={selected.sessionId} hit={selected} profile={hitProfile(selected, profiles)} accountLabel={hitAccountLabel(selected, accounts)} /> : <p className="muted ar-pad">Pick a session to read it. Replays are read-only.</p>}
        </div>
      </div>
    </div>
  )
}
