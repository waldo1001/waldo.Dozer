/** How the Terminal view treats a `terminal:data` event next to its attach snapshot (slice 24b, B9.3). Pure. */

export type DataDecision = 'queue' | 'write' | 'drop' | 'reattach'

/**
 * `snapshot` is null until `terminal.attach` answered: such events are queued and judged afterwards. An event of the snapshot's generation
 * with `seq <= snapshot.seq` is already inside the snapshot's buffer; an older generation is a shell that is gone; a newer generation
 * (a restart, or a Run on an exited shell) means the view must reset and attach again.
 */
export function decideData(snapshot: { generation: number; seq: number } | null, event: { generation: number; seq: number }): DataDecision {
  if (snapshot === null) return 'queue'
  if (event.generation > snapshot.generation) return 'reattach'
  if (event.generation < snapshot.generation) return 'drop'
  return event.seq <= snapshot.seq ? 'drop' : 'write'
}

export function exitText(exitCode: number | null, signal: number | null): string {
  if (signal !== null && signal !== 0) return `Shell ended by signal ${signal}.`
  return `Shell exited (code ${exitCode ?? 0}).`
}
