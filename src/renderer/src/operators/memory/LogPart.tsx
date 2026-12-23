/** Slice 211b (B7.6): the log, newest first, read-only. Main sends it in that order. */
export function LogPart({ log }: { log: readonly string[] }): React.JSX.Element {
  if (log.length === 0) return <p className="muted">Nothing logged yet.</p>
  return (
    <ul className="mem-log">
      {log.map((line, i) => (
        <li key={`${i}:${line}`}>{line}</li>
      ))}
    </ul>
  )
}
