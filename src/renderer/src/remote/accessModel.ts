import type { RemoteServing } from '../../../shared/remote'

/** B2.10: the lines under the switch of the `Remote access` card. An error replaces the rest. */
export function accessLines(serving: RemoteServing): string[] {
  if (serving.error !== null) return [`Remote access is off: ${serving.error}`]
  if (!serving.listening) return []
  return [`Attach from another computer with the target ${serving.target}`, serving.clients === 0 ? 'Nothing attached' : `${serving.clients} attached`]
}
