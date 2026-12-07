import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import hljs from 'highlight.js/lib/common'
import type { PathRef } from '../../../../shared/chatPaths'
import type { FileEntry, FileListing, FilePreview, SessionId } from '../../../../shared/contracts'
import { CodeCopyContext } from '../../chat/CodeCopyButton'
import { DocLinkContext } from '../../chat/docLink'
import { Markdown } from '../../chat/Markdown'
import { UiIcon } from '../../icons/UiIcon'
import { api } from '../../lib/api'
import { offTitle } from '../../remote/remoteModel'
import { useRemote } from '../../remote/useRemote'
import { folderName } from '../../../../shared/folderName'
import { chain, homeLabel, isInsidePath, placeChatFolder, routeOpen } from './chatRoots'
import { afterRead, afterSave, canSave, editReason, isDirty, startEdit, type EditState } from './editModel'
import { FileEditor } from './FileEditor'
import { displayPath, hiddenCountText, isMarkdownPath, splitHighlightedLines } from './filesModel'
import { PreviewHead } from './PreviewHead'

export interface FilesTabProps {
  sessionId: SessionId
  projectPath: string
  /** False while another tab shows: the tab stays mounted (P22) but fetches nothing. */
  active: boolean
  /** A path clicked in the chat; opens when `seq` changes, also on mount. */
  target: { ref: PathRef; seq: number } | null
  /** Called once the target has opened, so the parent can drop it: closing and reopening the panel must not reopen the last clicked path. */
  onTargetHandled?: () => void
}

type Listing = FileListing | { error: string }

interface PreviewState {
  /** Bumped per open, so a late answer for an earlier one is dropped. */
  token: number
  /** What was asked for (unresolved when it came from the chat). */
  asked: string
  line: number | null
  data: FilePreview | null
  error: string | null
  deleted: boolean
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
const MAX_HIGHLIGHT_CHARS = 500_000
const FLASH_MS = 2000
const FOLDER_GONE = 'That folder no longer exists.'

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** One `<span class="ln" id="L<n>">` per line; highlight.js escapes the text itself, so this HTML holds no raw file content. */
function linesHtml(text: string, language: string | null): string {
  const highlighted = language && text.length <= MAX_HIGHLIGHT_CHARS && hljs.getLanguage(language) ? hljs.highlight(text, { language, ignoreIllegals: true }).value : escapeHtml(text)
  return splitHighlightedLines(highlighted)
    .map((line, i) => `<span class="ln" id="L${i + 1}">${line}\n</span>`)
    .join('')
}

/** The Files tab (slice 17b, decisions 133-137, 152, 153): a project tree, a preview you can edit, Open and Reveal. */
export function FilesTab({ sessionId, projectPath, active, target, onTargetHandled }: FilesTabProps): React.JSX.Element {
  const [listings, setListings] = useState<Record<string, Listing>>({})
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [showSource, setShowSource] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  /** Slice 91b (P1, P4): folders outside the project that the chat named; they live as long as this component (decision 153). */
  const [chatRoots, setChatRoots] = useState<readonly string[]>([])
  const [home, setHome] = useState<string | null>(null)
  const [folderError, setFolderError] = useState<string | null>(null)
  const [flashPath, setFlashPath] = useState<string | null>(null)
  /** Slice 153b: the open editor (it lives next to `preview`, decision 1741) and the action waiting behind the "unsaved changes" bar. */
  const [edit, setEdit] = useState<EditState | null>(null)
  const [leave, setLeave] = useState<{ run: () => void } | null>(null)
  // Slice 122e (P22): Open and Show in Finder do nothing useful while the window shows a host.
  const offText = offTitle(useRemote().status)
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded
  const previewRef = useRef(preview)
  previewRef.current = preview
  const editRef = useRef(edit)
  editRef.current = edit
  /** The editor's scroll position, kept out of state so scrolling does not re-render. */
  const editScroll = useRef(0)
  const activeRef = useRef(active)
  activeRef.current = active
  const chatRootsRef = useRef(chatRoots)
  chatRootsRef.current = chatRoots
  const mounted = useRef(true)
  const targetToken = useRef(0)
  const pendingFlash = useRef<string | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const treeRef = useRef<HTMLDivElement>(null)
  const tokens = useRef(0)
  const handledSeq = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef(0)

  const loadDir = useCallback(
    (dir: string): void => {
      void api.files
        .list(sessionId, dir)
        .then((listing) => setListings((current) => ({ ...current, [dir]: listing })))
        .catch((e) =>
          setListings((current) => ({
            ...current,
            [dir]: { error: message(e) }
          }))
        )
    },
    [sessionId]
  )

  const readPreview = useCallback(
    (state: PreviewState, keepScroll: boolean | number, after?: () => void): void => {
      const top = typeof keepScroll === 'number' ? keepScroll : keepScroll ? scrollRef.current?.scrollTop : undefined
      void api.files
        .read(sessionId, state.asked)
        .then((data) => {
          // A read still in flight at unmount must not start a watcher after the unmount's own stop.
          if (!mounted.current || previewRef.current?.token !== state.token) return
          setPreview((current) => (current && current.token === state.token ? { ...current, data, error: null, deleted: false } : current))
          // Slice 153b rule 7: an open editor keeps its draft; a changed version only raises the conflict bar.
          setEdit((current) => (current && current.token === state.token ? afterRead(current, data) : current))
          after?.()
          if (top !== undefined) requestAnimationFrame(() => scrollRef.current && (scrollRef.current.scrollTop = top))
          const gone = data.kind === 'none' && data.reason === 'missing'
          void api.files.watch(sessionId, gone ? null : data.path).catch(() => undefined)
        })
        .catch((e) => {
          if (!mounted.current || previewRef.current?.token !== state.token) return
          setPreview((current) => (current && current.token === state.token ? { ...current, data: null, error: message(e) } : current))
          after?.()
          void api.files.watch(sessionId, null).catch(() => undefined)
        })
    },
    [sessionId]
  )

  const openPreview = useCallback(
    (path: string, line: number | null): void => {
      const state: PreviewState = {
        token: ++tokens.current,
        asked: path,
        line,
        data: null,
        error: null,
        deleted: false
      }
      previewRef.current = state
      setPreview(state)
      setEdit(null)
      setLeave(null)
      setShowSource(false)
      setActionError(null)
      readPreview(state, false)
    },
    [readPreview]
  )

  const closePreview = useCallback((): void => {
    previewRef.current = null
    setPreview(null)
    setEdit(null)
    setLeave(null)
    void api.files.watch(sessionId, null).catch(() => undefined)
  }, [sessionId])

  /** Rule 8: a move that leaves the editor runs at once when nothing is unsaved, else waits for Save, Discard or Keep editing. */
  const requestLeave = useCallback((run: () => void): void => {
    const current = editRef.current
    if (current?.saving) return
    if (current && isDirty(current)) setLeave({ run })
    else run()
  }, [])

  /** Rule 6: write the draft; on success the preview is re-read first and only then does the editor close, so the old text never flashes. */
  const save = useCallback(
    (overwrite: boolean, then?: () => void): void => {
      const current = editRef.current
      const shown = previewRef.current
      if (!current || !shown?.data || current.saving || (!overwrite && !canSave(current))) return
      setEdit({ ...current, saving: true, error: null })
      void api.files
        .write(sessionId, shown.data.path, current.draft, {
          version: current.version,
          eol: current.eol,
          bom: current.bom,
          overwrite
        })
        .then((result) => {
          if (!mounted.current || editRef.current?.token !== current.token) return
          const done = afterSave(current, result)
          setEdit(done.edit)
          if (!done.closed) return setLeave(null)
          const latest = previewRef.current
          if (!latest) return
          readPreview(latest, editScroll.current, () => {
            setEdit(null)
            setLeave(null)
            then?.()
          })
        })
        .catch((e) => {
          if (!mounted.current || editRef.current?.token !== current.token) return
          setEdit({
            ...current,
            saving: false,
            error: `Could not save: ${message(e)}`
          })
          setLeave(null)
        })
    },
    [sessionId, readPreview]
  )

  /** Reload: read the file again; an editable file replaces the draft and base, anything else closes the editor. */
  const reload = useCallback((): void => {
    const shown = previewRef.current
    if (!shown || !editRef.current) return
    void api.files
      .read(sessionId, shown.asked)
      .then((data) => {
        if (!mounted.current || previewRef.current?.token !== shown.token) return
        setPreview((current) => (current && current.token === shown.token ? { ...current, data, error: null, deleted: false } : current))
        setEdit(startEdit(data, shown.token, editScroll.current))
        setLeave(null)
      })
      .catch((e) => setEdit((current) => (current ? { ...current, error: `Could not reload: ${message(e)}` } : current)))
  }, [sessionId])

  const startEditing = (): void => {
    const shown = previewRef.current
    if (!shown?.data) return
    const next = startEdit(shown.data, shown.token, scrollRef.current?.scrollTop ?? 0)
    if (!next) return
    editScroll.current = next.scrollTop
    setLeave(null)
    setEdit(next)
  }

  const cancelEdit = (): void => requestLeave(() => setEdit(null))

  /** The root, every expanded folder and the open preview, once (P22: on return, a turn result, Refresh). */
  const refresh = useCallback((): void => {
    loadDir(projectPath)
    for (const dir of new Set([...chatRootsRef.current, ...expandedRef.current])) loadDir(dir)
    const current = previewRef.current
    if (current) readPreview(current, true)
  }, [loadDir, projectPath, readPreview])

  useEffect(() => {
    if (active) refresh()
  }, [active, refresh])

  useEffect(() => {
    const off = api.on('session:event', ({ sessionId: id, event }) => {
      if (id === sessionId && event.type === 'turn_result' && activeRef.current) refresh()
    })
    return off
  }, [sessionId, refresh])

  useEffect(() => {
    const off = api.on('files:changed', ({ sessionId: id, path, deleted }) => {
      const current = previewRef.current
      if (id !== sessionId || !activeRef.current || !current?.data || current.data.path !== path) return
      if (deleted) setPreview((c) => (c && c.token === current.token ? { ...c, deleted: true } : c))
      else readPreview(current, true)
    })
    return off
  }, [sessionId, readPreview])

  useEffect(() => {
    void api.panel
      .environment(sessionId)
      .then((env) => mounted.current && setHome(env.home ?? null))
      .catch(() => undefined)
  }, [sessionId])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (flashTimer.current) clearTimeout(flashTimer.current)
      void api.files.watch(sessionId, null).catch(() => undefined)
    }
  }, [sessionId])

  const expandAndLoad = useCallback(
    (dirs: readonly string[]): void => {
      if (dirs.length === 0) return
      setExpanded((current) => new Set([...current, ...dirs]))
      for (const dir of dirs) loadDir(dir)
    },
    [loadDir]
  )

  /** B4: a path from the chat. A folder expands in the project tree or becomes a "From the chat" root; anything else previews as before. */
  const openTargetNow = useCallback(
    (ref: PathRef): void => {
      const token = ++targetToken.current
      setFolderError(null)
      void api.files
        .read(sessionId, ref.path)
        .then(
          (data) => routeOpen(data, ref.path),
          (e: unknown) => routeOpen(e instanceof Error ? e : new Error(String(e)), ref.path)
        )
        .then((route) => {
          if (!mounted.current || token !== targetToken.current) return
          if (route.kind === 'preview') return openPreview(ref.path, ref.line)
          closePreview()
          if (!route.outside) {
            if (route.missing) return setFolderError(FOLDER_GONE)
            pendingFlash.current = route.path
            return expandAndLoad(chain(projectPath, route.path).slice(1))
          }
          const placed = placeChatFolder(chatRootsRef.current, route.path)
          setChatRoots(placed.roots)
          pendingFlash.current = route.path
          expandAndLoad(route.missing ? [placed.root] : chain(placed.root, placed.expandTo))
        })
    },
    [sessionId, projectPath, openPreview, closePreview, expandAndLoad]
  )

  /** A chat path leaves the editor like Back does (rule 8). */
  const openTarget = useCallback((ref: PathRef): void => requestLeave(() => openTargetNow(ref)), [requestLeave, openTargetNow])

  useEffect(() => {
    if (!target || !active || target.seq === handledSeq.current) return
    handledSeq.current = target.seq
    openTarget(target.ref)
    onTargetHandled?.()
  }, [target, active, openTarget, onTargetHandled])

  // A folder click: scroll the row of the clicked folder into view and flash it, once its row exists (the listings arrive after the click).
  useLayoutEffect(() => {
    const path = pendingFlash.current
    if (path === null || preview) return
    const row = [...(treeRef.current?.querySelectorAll<HTMLElement>('[data-path]') ?? [])].find((el) => el.getAttribute('data-path') === path)
    if (!row) return
    pendingFlash.current = null
    row.scrollIntoView({ block: 'center' })
    setFlashPath(path)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlashPath(null), FLASH_MS)
  })

  const text = preview?.data?.kind === 'text' ? preview.data : null
  const html = useMemo(() => (text ? linesHtml(text.text, text.language) : ''), [text?.text, text?.language])
  const docLink = useMemo(
    () =>
      text
        ? {
            fileDir: text.path.replace(/\/[^/]*$/, '') || '/',
            open: openTarget
          }
        : null,
    [text?.path, openTarget]
  )

  // :line from a chat path: scroll to it once per open.
  useLayoutEffect(() => {
    const current = preview
    if (!current || current.line === null || !text || scrolledFor.current === current.token) return
    scrolledFor.current = current.token
    const line = scrollRef.current?.querySelector<HTMLElement>(`#L${current.line}`)
    line?.classList.add('hl')
    line?.scrollIntoView({ block: 'center' })
  }, [preview, text, html])

  const toggleDir = (dir: string): void => {
    const next = new Set(expanded)
    if (next.has(dir)) next.delete(dir)
    else {
      next.add(dir)
      loadDir(dir)
    }
    setExpanded(next)
  }

  const onEntry = (entry: FileEntry): void => {
    if (entry.locked) return
    if (entry.kind === 'dir') return toggleDir(entry.path)
    if (entry.kind === 'file') return openPreview(entry.path, null)
    // A link: its target decides. A folder lists, anything else previews.
    if (expanded.has(entry.path)) return toggleDir(entry.path)
    void api.files
      .list(sessionId, entry.path)
      .then((listing) => {
        setListings((current) => ({ ...current, [entry.path]: listing }))
        setExpanded((current) => new Set(current).add(entry.path))
      })
      .catch(() => openPreview(entry.path, null))
  }

  const act = (run: () => Promise<void>): void => {
    setActionError(null)
    void run().catch((e) => setActionError(message(e)))
  }

  const removeRoot = (root: string): void => {
    setChatRoots((current) => current.filter((r) => r !== root))
    setExpanded((current) => new Set([...current].filter((dir) => !isInsidePath(dir, root))))
  }

  const renderDir = (dir: string, depth: number, rootListing = false): React.ReactNode => {
    const listing = listings[dir]
    if (!listing) return <div className="fp-note">Loading…</div>
    if ('error' in listing) return <div className="fp-note fp-error">{rootListing && listing.error === 'Folder not found' ? FOLDER_GONE : listing.error}</div>
    if (listing.entries.length === 0) return <div className="fp-note">Empty folder</div>
    return (
      <>
        {listing.entries.map((entry) => {
          const open = expanded.has(entry.path)
          return (
            <div key={entry.path}>
              <button
                className={`fp-row${entry.locked ? ' locked' : ''}${flashPath === entry.path ? ' fp-flash' : ''}`}
                data-path={entry.path}
                style={{ paddingLeft: 8 + Math.min(depth, 8) * 12 }}
                disabled={entry.locked}
                title={entry.locked ? 'Locked: this location is never shown' : entry.path}
                aria-expanded={entry.kind === 'file' ? undefined : open}
                onClick={() => onEntry(entry)}
              >
                <span className="fp-caret" aria-hidden="true">
                  {entry.kind === 'file' ? '' : open ? '▾' : '▸'}
                </span>
                <span className="fp-name">{entry.name}</span>
                {entry.kind === 'link' && <span className="fp-tag">link</span>}
                {entry.locked && <span className="fp-tag">locked</span>}
              </button>
              {open && renderDir(entry.path, depth + 1)}
            </div>
          )
        })}
        {listing.truncated && listing.entries.length === 5000 && <div className="fp-note">{hiddenCountText(listing.entries.length, listing.total)}</div>}
      </>
    )
  }

  if (preview) {
    const data = preview.data
    const shown = data ? displayPath(data.path, projectPath, data.outsideProject) : { text: preview.asked, outside: false }
    const editor = edit !== null && edit.token === preview.token ? edit : null
    return (
      <div className="fp">
        <PreviewHead
          pathText={shown.text}
          pathTitle={data?.path ?? preview.asked}
          outside={shown.outside}
          actions={data != null && !(data.kind === 'none' && data.reason === 'missing')}
          openable={data?.openable ?? false}
          openRefusedReason={data?.openRefusedReason ?? null}
          markdown={text !== null && data != null && isMarkdownPath(data.path)}
          showSource={showSource}
          onBack={() => requestLeave(closePreview)}
          onOpen={() => data && act(() => api.files.open(sessionId, data.path))}
          onReveal={() => data && act(() => api.files.reveal(sessionId, data.path))}
          onToggleSource={() => setShowSource(!showSource)}
          offTitle={offText}
          editing={editor !== null}
          editReason={editReason(data, offText)}
          dirty={editor !== null && isDirty(editor)}
          canSave={editor !== null && canSave(editor)}
          onEdit={startEditing}
          onSave={() => save(false)}
          onCancel={cancelEdit}
        />
        {actionError && <div className="fp-note fp-error">{actionError}</div>}
        {preview.deleted && <div className="fp-note fp-error">File no longer exists</div>}
        {editor?.error && <div className="fp-note fp-error">{editor.error}</div>}
        {editor?.conflict && (
          <div className="fp-banner fp-bar">
            <span>This file changed on disk.</span>
            <button className="po-button" onClick={reload}>
              Reload
            </button>
            <button className="po-button" disabled={editor.saving} onClick={() => save(true)}>
              Overwrite
            </button>
          </div>
        )}
        {editor && leave && (
          <div className="fp-banner fp-bar">
            <span>You have unsaved changes.</span>
            <button className="po-button" disabled={!canSave(editor)} onClick={() => save(false, leave.run)}>
              Save
            </button>
            <button
              className="po-button"
              disabled={editor.saving}
              onClick={() => {
                const { run } = leave
                setEdit(null)
                setLeave(null)
                run()
              }}
            >
              Discard
            </button>
            <button className="po-button" onClick={() => setLeave(null)}>
              Keep editing
            </button>
          </div>
        )}
        {editor ? (
          <FileEditor
            value={editor.draft}
            scrollTop={editor.scrollTop}
            disabled={editor.saving}
            onChange={(value) => setEdit((current) => (current ? { ...current, draft: value, error: null } : current))}
            onScroll={(top) => {
              editScroll.current = top
            }}
            onSave={() => save(false)}
            onCancel={cancelEdit}
          />
        ) : (
          <div className="fp-scroll" ref={scrollRef}>
            {preview.error && <div className="fp-note fp-error">{preview.error}</div>}
            {!data && !preview.error && <div className="fp-note">Loading…</div>}
            {text && text.truncated && <div className="fp-banner">Truncated; open externally to see it all</div>}
            {text && isMarkdownPath(text.path) && !showSource && (
              <div className="fp-md">
                <DocLinkContext.Provider value={docLink}>
                  <CodeCopyContext.Provider value={false}>
                    <Markdown text={text.text} />
                  </CodeCopyContext.Provider>
                </DocLinkContext.Provider>
              </div>
            )}
            {text && (!isMarkdownPath(text.path) || showSource) && (
              <pre className="fp-code">
                <code dangerouslySetInnerHTML={{ __html: html }} />
              </pre>
            )}
            {data?.kind === 'image' && <img className="fp-image" src={data.dataUrl} alt={shown.text} />}
            {data?.kind === 'none' && (
              <div className="fp-note">
                <div>{shown.text}</div>
                {data.size !== null && <div>{data.size.toLocaleString('en-US')} bytes</div>}
                <div>{data.reason === 'binary' ? 'This file is not text or a supported image, so there is no preview.' : data.reason === 'too_large' ? 'This image is larger than 10 MB, so there is no preview.' : 'This file no longer exists.'}</div>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  const root = listings[projectPath]
  return (
    <div className="fp">
      <div className="fp-head">
        <span className="fp-path" title={projectPath}>
          {folderName(projectPath)}
        </span>
        <button
          className="po-button icon"
          aria-label="Refresh"
          title="Refresh"
          onClick={() => {
            setFolderError(null)
            setActionError(null)
            refresh()
          }}
        >
          <UiIcon name="refresh" />
        </button>
      </div>
      {actionError && <div className="fp-note fp-error">{actionError}</div>}
      <div className="fp-scroll" ref={treeRef}>
        {folderError && <div className="fp-note fp-error">{folderError}</div>}
        {root || active ? renderDir(projectPath, 0) : null}
        {chatRoots.length > 0 && (
          <>
            <div className="fp-section">From the chat</div>
            {chatRoots.map((path) => {
              const open = expanded.has(path)
              return (
                <div key={path}>
                  <div className={`fp-row fp-root${flashPath === path ? ' fp-flash' : ''}`} data-path={path} style={{ paddingLeft: 8 }}>
                    <button className="fp-root-main" title={path} aria-expanded={open} onClick={() => toggleDir(path)}>
                      <span className="fp-caret" aria-hidden="true">
                        {open ? '▾' : '▸'}
                      </span>
                      <span className="fp-name">{homeLabel(path, home)}</span>
                    </button>
                    <button className="po-button icon" disabled={offText !== null} aria-label="Show in Finder" title={offText ?? 'Show in Finder'} onClick={() => act(() => api.files.reveal(sessionId, path))}>
                      <UiIcon name="reveal" />
                    </button>
                    <button className="po-button" aria-label="Remove from the list" title="Remove from the list" onClick={() => removeRoot(path)}>
                      ×
                    </button>
                  </div>
                  {open && renderDir(path, 1, true)}
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}
