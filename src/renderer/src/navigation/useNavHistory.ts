/** Slice 158a (decisions 1831 to 1844, rule 9): the history of this window, in memory only (P5). */
import { useEffect, useMemo, useReducer, useRef } from 'react'
import { useOverview } from '../overview/OverviewProvider'
import { useSchedules } from '../schedules/useSchedules'
import { useShell } from '../shell/ShellProvider'
import type { Route } from '../shell/store'
import { useWorkspace } from '../workspace/WorkspaceProvider'
import { EMPTY_HISTORY, canStep, jump, menuEntries, placeExists, placeLabel, placeOf, record, routeOfPlace, step, type NavHistory, type Place, type PlaceContext } from './history'
import type { NavDirection } from './navKeys'

export interface NavController {
  /** The route changed: record its place (`null` is not recorded). A place of the current key changes nothing. */
  observe(place: Place | null): void
  history(): NavHistory
  canStep(dir: NavDirection): boolean
  go(dir: NavDirection): void
  goTo(index: number): void
  menu(dir: NavDirection): { index: number; label: string }[]
}

const sign = (dir: NavDirection): -1 | 1 => (dir === 'back' ? -1 : 1)

export function createNavController(opts: { select(route: Route): void; context(): PlaceContext; onChange?(): void }): NavController {
  let history: NavHistory = EMPTY_HISTORY
  const exists = (p: Place): boolean => placeExists(p, opts.context())
  const set = (next: NavHistory): void => {
    if (next === history) return
    history = next
    opts.onChange?.()
  }
  return {
    observe: (place) => {
      if (place) set(record(history, place))
    },
    history: () => history,
    canStep: (dir) => canStep(history, sign(dir), exists),
    go: (dir) => {
      const next = step(history, sign(dir), exists)
      if (!next) return
      set(next)
      opts.select(routeOfPlace(next.entries[next.index]!))
    },
    goTo: (index) => {
      const entry = history.entries[index]
      if (!entry || index === history.index) return
      set(jump(history, index))
      opts.select(routeOfPlace(entry))
    },
    menu: (dir) => {
      const ctx = opts.context()
      return menuEntries(history, sign(dir), exists).map((index) => ({ index, label: placeLabel(history.entries[index]!, ctx) }))
    }
  }
}

export interface NavApi {
  readonly canBack: boolean
  readonly canForward: boolean
  canStep(dir: NavDirection): boolean
  go(dir: NavDirection): void
  goTo(index: number): void
  menu(dir: NavDirection): { index: number; label: string }[]
}

/** What the buttons, the keys and the list use; the flags are read when asked, never stale. */
export function navApi(controller: NavController): NavApi {
  return {
    get canBack() {
      return controller.canStep('back')
    },
    get canForward() {
      return controller.canStep('forward')
    },
    canStep: (dir) => controller.canStep(dir),
    go: (dir) => controller.go(dir),
    goTo: (index) => controller.goTo(index),
    menu: (dir) => controller.menu(dir)
  }
}

export function useNavHistory(): NavApi {
  const { state, select, profileById, accountById } = useShell()
  const { summaries, listLoaded, spaces, spacesLoaded, chatFolder, remoteGroups } = useOverview()
  const { visible } = useWorkspace()
  const { schedules, loaded: schedulesLoaded } = useSchedules()
  const [, rerender] = useReducer((n: number) => n + 1, 0)

  const context: PlaceContext = { summaries, listLoaded, spaces, spacesLoaded, chatFolder, remoteGroups, profileById, accountById, schedules, schedulesLoaded }
  const latest = useRef(context)
  latest.current = context
  const selectRef = useRef(select)
  selectRef.current = select

  const controller = useMemo(
    () => createNavController({ select: (route) => selectRef.current(route), context: () => latest.current, onChange: rerender }),
    []
  )
  useEffect(() => {
    controller.observe(placeOf(state.route, summaries, visible))
  }, [controller, state.route, summaries, visible])

  return useMemo(() => navApi(controller), [controller])
}
