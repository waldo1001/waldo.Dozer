import type { Route } from '../shell/store'

/**
 * B5.3: Cmd+Shift+B opens the brain; on the brain it goes back to the route it came from (memory only; `home` without one).
 * Returns the route to select and the route to remember.
 */
export function toggleBrainRoute(current: Route, previous: Route | null): { route: Route; previous: Route | null } {
  if (current.kind === 'brain') return { route: previous ?? { kind: 'home' }, previous: null }
  return { route: { kind: 'brain' }, previous: current }
}
