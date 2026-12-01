import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AppSettings, DiffFile, Space, SpaceDiff } from '../../../shared/contracts'
import { folderName } from '../../../shared/folderName'
import { testCopyFromSearch, windowTitle } from '../../../shared/testCopy'
import { UiIcon } from '../icons/UiIcon'
import { api } from '../lib/api'
import { offTitle } from '../remote/remoteModel'
import { useRemote } from '../remote/useRemote'
import { DiffBody } from './DiffBody'
import { commitKey, DiffList, uncommittedKey } from './DiffList'
import './diff.css'

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/** Every file of a diff with its selection key, in list order. */
function filesOf(diff: SpaceDiff | null): Array<{ key: string; file: DiffFile }> {
  if (diff === null || 'error' in diff) return []
  return [
    ...diff.uncommitted.map((file) => ({ key: uncommittedKey(file.path), file })),
    ...diff.notPushed.flatMap((commit) => commit.files.map((file) => ({ key: commitKey(commit.hash, file.path), file })))
  ]
}

export function titleOf(space: Space | undefined, path: string): string {
  const name = space?.name ?? folderName(path)
  return space?.branch ? `Changes — ${name} (⎇ ${space.branch})` : `Changes — ${name}`
}

/** The renderer of a Changes window (`?view=diff&space=<path>`): read-only, reloads on focus and Refresh (P7). */
export function DiffApp(props: { space: string }): React.JSX.Element {
  const { space } = props
  const [diff, setDiff] = useState<SpaceDiff | null>(null)
  const [title, setTitle] = useState(() => titleOf(undefined, space))
  const [layout, setLayout] = useState<AppSettings['diffLayout']>('unified')
  const [selected, setSelected] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  // Slice 122e (P22): the file is on the host's disk; VS Code on this Mac cannot open it.
  const offText = offTitle(useRemote().status)

  const reload = useCallback(() => {
    api.git.diff(space).then(
      (next) => {
        setDiff(next)
        const keys = filesOf(next).map((entry) => entry.key)
        // The selected file stays selected when it is still present; else the first one.
        setSelected((current) => (current !== null && keys.includes(current) ? current : (keys[0] ?? null)))
      },
      (error: unknown) => setDiff({ error: message(error) })
    )
  }, [space])

  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])

  useEffect(() => {
    api.sessions.spaces().then(
      (spaces) => setTitle(titleOf(spaces.find((s) => s.path === space), space)),
      () => undefined
    )
    api.settings.get().then(
      (settings) => setLayout(settings.diffLayout),
      () => undefined
    )
    return api.on('settings:changed', (settings) => setLayout(settings.diffLayout))
  }, [space])

  const chooseLayout = (next: AppSettings['diffLayout']): void => {
    setLayout(next)
    void api.settings.update({ diffLayout: next }).catch(() => undefined)
  }

  // The native window title is set by main and never replaced by the page; the page title says the same (smoke checks read it).
  useEffect(() => {
    document.title = testCopyFromSearch(window.location.search) ? `${windowTitle(true)} — ${title}` : title
  }, [title])

  const entries = useMemo(() => filesOf(diff), [diff])
  const current = entries.find((entry) => entry.key === selected)
  useEffect(() => setOpenError(null), [selected])

  const openInCode = (file: DiffFile): void => {
    setOpenError(null)
    api.git.openFile(space, file.path).catch((error: unknown) => setOpenError(message(error)))
  }

  return (
    <div className="df">
      <div className="df-toolbar">
        <span className="df-title">{title}</span>
        <span className="df-spacer" />
        <div className="df-toggle" role="group" aria-label="Layout">
          <button type="button" aria-pressed={layout === 'unified'} onClick={() => chooseLayout('unified')}>
            Unified
          </button>
          <button type="button" aria-pressed={layout === 'split'} onClick={() => chooseLayout('split')}>
            Side by side
          </button>
        </div>
        <button type="button" className="df-refresh" aria-label="Refresh" title="Refresh" onClick={reload}>
          <UiIcon name="refresh" />
        </button>
      </div>
      <div className="df-main">
        {diff === null ? <div className="df-list df-message">Loading…</div> : <DiffList diff={diff} selected={selected} onSelect={setSelected} />}
        <div className="df-view">
          {current && (
            <>
              <div className="df-file-head">
                <span className="df-file-path">{current.file.oldPath !== undefined ? `${current.file.oldPath} → ${current.file.path}` : current.file.path}</span>
                {current.file.status !== 'D' && (
                  <button type="button" disabled={offText !== null} title={offText ?? undefined} onClick={() => openInCode(current.file)}>
                    Open in VS Code
                  </button>
                )}
                {openError !== null && <span className="df-error">{openError}</span>}
              </div>
              <div className="df-scroll">
                <DiffBody file={current.file} layout={layout} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
