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

/** What an attach snapshot says about the shell's end (null while it runs); the signal survives a re-attach (round 1). */
export function exitOfSnapshot(snapshot: {
  state: 'running' | 'exited'
  exitCode: number | null
  exitSignal?: number | null
}): { exitCode: number | null; signal: number | null } | null {
  return snapshot.state === 'exited' ? { exitCode: snapshot.exitCode, signal: snapshot.exitSignal ?? null } : null
}

/** One attach at a time: a Restart that finishes while an attach is in flight must not start a second, overlapping one. */
export function createAttachGuard(): { readonly inFlight: boolean; tryBegin(): boolean; end(): void } {
  let inFlight = false
  return {
    get inFlight() {
      return inFlight
    },
    tryBegin() {
      if (inFlight) return false
      inFlight = true
      return true
    },
    end() {
      inFlight = false
    }
  }
}
