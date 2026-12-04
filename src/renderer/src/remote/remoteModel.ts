import { deviceWord, type Device } from '../../../shared/device'
import type { RemoteHostEntry, RemoteStatus } from '../../../shared/remote'
import { isWindowsRenderer } from '../lib/platformKeys'

/** B3.10: the row at the top of the sidebar. `failed` reads `This Mac`: the error goes on a second line (`switchErrorLine`). */
export function switchRowText(status: RemoteStatus, device: Device = deviceWord(isWindowsRenderer())): string {
  const host = status.name ?? 'the host'
  switch (status.state) {
    case 'connecting':
      return `Connecting to ${host}…`
    case 'attached':
      return `On ${host}`
    case 'reconnecting':
      return `Reconnecting to ${host}…`
    default:
      return `This ${device}`
  }
}

/** B3.10: the second line of a failed switch: the error, with the detail of ssh when there is one. */
export function switchErrorLine(status: RemoteStatus): string | null {
  return status.state === 'failed' ? status.error : null
}

/** B3.10: `This Mac`, then one item per host; the shown one is checked (while connecting the window still shows this Mac). */
export function switchMenu(hosts: RemoteHostEntry[], status: RemoteStatus, device: Device = deviceWord(isWindowsRenderer())): Array<{ id: string | null; label: string; checked: boolean }> {
  return [
    { id: null, label: `This ${device}`, checked: !status.showsHost },
    ...hosts.map((h) => ({ id: h.id, label: h.name, checked: status.showsHost && status.hostId === h.id }))
  ]
}

/** B3.10 (P17): asked first when a draft holds text, because the switch reloads the window. */
export function switchConfirmText(name: string | null, device: Device = deviceWord(isWindowsRenderer())): string {
  return `Switch to ${name ?? `this ${device}`}? The text you are writing is lost.`
}

/** B3.10: shown when this Mac supports it and there is a host to switch to or something to report. */
export function switchVisible(hosts: RemoteHostEntry[], status: RemoteStatus): boolean {
  return status.supported && (hosts.length > 0 || status.state !== 'detached')
}

/**
 * B3.10: choosing the item that is already shown does nothing only when the state is settled (`attached`, `detached`). While
 * `connecting` or `failed` This Mac is the checked item, and choosing it is how the user ends the attempt or clears the error.
 */
export function switchPickIsNoop(status: RemoteStatus, item: { id: string | null; label: string; checked: boolean }): boolean {
  return item.checked && (status.state === 'attached' || status.state === 'detached')
}

/** B6.2: while `reconnecting`, choosing the shown host is "retry now": nothing reloads, so no draft question. */
export function switchPickIsRetry(status: RemoteStatus, item: { id: string | null; label: string; checked: boolean }): boolean {
  return item.checked && item.id !== null && status.state === 'reconnecting'
}

/** P17, B3.10: with draft text the menu asks first before every pick that is not a no-op (a switch can reload the window, and the window may still show the other side); not for a retry-now pick. */
export function switchNeedsConfirm(status: RemoteStatus, item: { id: string | null; label: string; checked: boolean }, hasDraftText: boolean): boolean {
  return hasDraftText && !switchPickIsNoop(status, item) && !switchPickIsRetry(status, item)
}

/** B5.4 (P22): the tooltip of a control that cannot work while the window shows a host; `null` when it can (the control stays enabled). */
export function offTitle(status: RemoteStatus | null): string | null {
  return status?.showsHost ? `Not available on ${status.name ?? 'the host'}.` : null
}

/** B6.7 (P16): the second line of the switch while the window shows a host and this Mac's own sessions wait; `null` for none. */
export function localWaitingText(count: number, device: Device = deviceWord(isWindowsRenderer())): string | null {
  if (!(count > 0)) return null
  return count === 1 ? `1 session on this ${device} needs you` : `${count} sessions on this ${device} need you`
}
