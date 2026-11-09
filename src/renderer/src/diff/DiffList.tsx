import type { DiffCommit, DiffFile, SpaceDiff } from '../../../shared/contracts'

/** Selection keys: `u:<path>` for an uncommitted file, `<hash>:<path>` for a file of a commit. */
export const uncommittedKey = (path: string): string => `u:${path}`
export const commitKey = (hash: string, path: string): string => `${hash}:${path}`

const pad = (n: number): string => String(n).padStart(2, '0')
/** `YYYY-MM-DD HH:MM` in local time; the input as is when it is not a date. */
export function localDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function FileRow(props: { file: DiffFile; k: string; selected: string | null; onSelect(key: string): void }): React.JSX.Element {
  const { file, k, selected, onSelect } = props
  return (
    <li>
      <button type="button" className="df-file" aria-selected={selected === k} onClick={() => onSelect(k)}>
        <span className={`df-status df-st-${file.status === '?' ? 'new' : file.status}`}>{file.status}</span>
        <span className="df-path">{file.oldPath !== undefined ? `${file.oldPath} → ${file.path}` : file.path}</span>
      </button>
    </li>
  )
}

function CommitBlock(props: { commit: DiffCommit; selected: string | null; onSelect(key: string): void }): React.JSX.Element {
  const { commit, selected, onSelect } = props
  return (
    <div className="df-commit">
      <div className="df-commit-head">
        <span className="df-hash">{commit.short}</span> {commit.subject}
      </div>
      <div className="df-commit-meta muted">
        {commit.author} · {localDate(commit.date)}
      </div>
      <ul className="df-files">
        {commit.files.map((file) => (
          <FileRow key={file.path} file={file} k={commitKey(commit.hash, file.path)} selected={selected} onSelect={onSelect} />
        ))}
      </ul>
    </div>
  )
}

/** The left column of the Changes window (B15). Pure: no api calls. */
export function DiffList(props: { diff: SpaceDiff; selected: string | null; onSelect(key: string): void }): React.JSX.Element {
  const { diff, selected, onSelect } = props
  if ('error' in diff) return <div className="df-list df-message">{diff.error}</div>
  if (diff.uncommitted.length === 0 && diff.notPushed.length === 0) return <div className="df-list df-message">No changes</div>
  return (
    <div className="df-list">
      {diff.uncommitted.length > 0 && (
        <section className="df-section">
          <h3 className="df-label">Uncommitted ({diff.uncommitted.length})</h3>
          <ul className="df-files">
            {diff.uncommitted.map((file) => (
              <FileRow key={file.path} file={file} k={uncommittedKey(file.path)} selected={selected} onSelect={onSelect} />
            ))}
          </ul>
        </section>
      )}
      {diff.notPushed.length > 0 && (
        <section className="df-section">
          <h3 className="df-label">Not pushed ({diff.ahead})</h3>
          {diff.notPushed.map((commit) => (
            <CommitBlock key={commit.hash} commit={commit} selected={selected} onSelect={onSelect} />
          ))}
          {diff.olderNotShown > 0 && <div className="df-note muted">and {diff.olderNotShown} older commits not shown</div>}
        </section>
      )}
      {diff.truncated && <div className="df-note muted">Some changes are not shown</div>}
    </div>
  )
}
