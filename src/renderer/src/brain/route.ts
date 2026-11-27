import type { Route } from '../shell/store'

/** B5.3: follows every route change; the brain itself is never remembered, so "back" is the screen before it, however it was opened. */
export function lastNonBrainRoute(previous: Route | null, current: Route): Route | null {
  return current.kind === 'brain' ? previous : current
}

/** B5.3: Cmd+Shift+B opens the brain; on the brain it goes back to the last route that was not the brain (`home` without one). */
export function toggleBrainRoute(current: Route, lastNonBrain: Route | null): Route {
  if (current.kind === 'brain') return lastNonBrain ?? { kind: 'home' }
  return { kind: 'brain' }
}
