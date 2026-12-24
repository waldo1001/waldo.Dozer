import type { OperatorId, SessionId, SessionSummary } from '../../../../shared/contracts'
import { operatorOfPath } from '../../../../shared/operators'
import type { RemoteOpenGroup, RemoteOperatorGroup } from '../../../../shared/remote'
import { friendlyError } from '../../shell/errors'

/** Slice 215b (B5): the pure rules of the remote rows in the Operators section; the components only wire them. */

export interface RemoteOperatorEntry {
  hostId: string
  hostName: string
  state: RemoteOperatorGroup['state']
  operator: import('../../../../shared/contracts').Operator
  /** The open sessions of that host's open group whose folder is the operator's home, in the open group's order. */
  live: SessionSummary[]
}

/** B5.2: per group (the hosts' order), per operator (the host's order), one entry with the conversations of the host's open group. */
export function remoteOperatorEntries(groups: readonly RemoteOperatorGroup[], openGroups: readonly RemoteOpenGroup[]): RemoteOperatorEntry[] {
  return groups.flatMap((group) => {
    const open = openGroups.find((g) => g.hostId === group.hostId)
    return group.operators.map((operator) => ({
      hostId: group.hostId,
      hostName: group.name,
      state: group.state,
      operator,
      live: (open?.sessions ?? []).filter((s) => operatorOfPath(group.operators, s.projectPath)?.id === operator.id)
    }))
  })
}

/** B5.7: the title of a row of a host that is not `open`; null when the host is open. */
export function remoteRowTitle(entry: Pick<RemoteOperatorEntry, 'state' | 'hostName'>): string | null {
  if (entry.state === 'unreachable') return `${entry.hostName} is not reachable.`
  if (entry.state === 'connecting') return `Connecting to ${entry.hostName}...`
  return null
}

/** B5.1: no remote rows while the window shows a host (its operators are the section itself). */
export function shownRemoteGroups(groups: readonly RemoteOperatorGroup[], showsHost: boolean): readonly RemoteOperatorGroup[] {
  return showsHost ? [] : groups
}

/** B5.3: the badge of a remote row: waiting conversations, else a dot for an unread one. */
export function remoteBadgeOf(entry: Pick<RemoteOperatorEntry, 'live'>): { waiting: number; unread: boolean } {
  return { waiting: entry.live.filter((s) => s.status === 'waiting').length, unread: entry.live.some((s) => s.unread) }
}

/** The key of a remote row in the folded, pending and error sets. */
export const remoteKey = (hostId: string, operatorId: OperatorId): string => `${hostId}:${operatorId}`

/** B2.3 (decisions 1438, 1746): a file cannot cross to the host, so dropping one into the inbox says why while a host is shown. */
export function fileDropReason(showsHost: boolean, hostName: string | null): string | null {
  return showsHost ? `Not available on ${hostName ?? 'this Mac'}.` : null
}

export interface RemoteStarterDeps {
  start(hostId: string, operatorId: OperatorId): Promise<SessionSummary>
  opened(summary: SessionSummary, hostId: string): void
  /** Every change of what is pending and of the errors kept under the rows. */
  changed(pending: ReadonlySet<string>, errors: ReadonlyMap<string, string>): void
}

/**
 * B5.5 (215a review): `New conversation` on a host's row. The start dialog of main is one object for every host (`startDialog.ts`): a second
 * open cancels the first waiter and the first start's `end()` then cancels the second. So one start runs at a time across all rows and hosts,
 * and a click while any start is pending is ignored (every remote `New conversation` button is disabled too).
 */
export function createRemoteStarter(deps: RemoteStarterDeps): { run(hostId: string, operatorId: OperatorId): Promise<void> } {
  const pending = new Set<string>()
  const errors = new Map<string, string>()
  const publish = (): void => deps.changed(new Set(pending), new Map(errors))
  return {
    async run(hostId, operatorId) {
      const key = remoteKey(hostId, operatorId)
      if (pending.size > 0) return
      pending.add(key)
      errors.delete(key)
      publish()
      try {
        deps.opened(await deps.start(hostId, operatorId), hostId)
      } catch (e) {
        errors.set(key, friendlyError(e))
      } finally {
        pending.delete(key)
        publish()
      }
    }
  }
}

export type RemoteSessionRef = { hostId: string; sessionId: SessionId }
