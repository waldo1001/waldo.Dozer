import { useEffect, useState } from 'react'
import type { DozerApi, Operator, OperatorResult, Space } from '../../../../shared/contracts'
import { pathKey, sameSpace, spaceNameOf, spacesOf } from '../../../../shared/operatorReach'
import type { LinkComputer } from '../../../../shared/remoteLinks'
import { api } from '../../lib/api'
import { useOverview } from '../../overview/OverviewProvider'
import { useRemote } from '../../remote/useRemote'
import { friendlyError } from '../../shell/errors'
import { computerUp, spaceRowKey, type RemoteSpaces } from './model'

/** Slice 212b (B8.1, P17): the block `Spaces` of the operator's screen. Each control calls its `api.operators` call at once, outside `Save`. */

/** The spaces of the user that are not hidden and not yet on the operator's list, by name, then path (B8.1). */
export function availableSpaces(operator: Pick<Operator, 'spaces'>, spaces: readonly Space[]): Space[] {
  // Slice 258h: a path listed for another computer does not hide the space of this one.
  const listed = new Set(spacesOf(operator).filter((s) => !s.computer).map((s) => pathKey(s.path)))
  return spaces.filter((s) => !s.hidden && !listed.has(pathKey(s.path))).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** B8.1: null when the call went through, else the text to show under the block. */
export async function applySpaceCall(call: () => Promise<OperatorResult>): Promise<string | null> {
  try {
    const result = await call()
    return result.ok ? null : result.error
  } catch (e) {
    return friendlyError(e)
  }
}

/**
 * Slice 258h (B11.5): the spaces of each connected computer, handed to `got` as they arrive, in the order of `computers`. One computer that
 * cannot be asked (its switch is off, no answer) offers nothing and holds nobody up.
 */
export async function loadRemoteSpaces(computers: readonly LinkComputer[], ask: (name: string) => Promise<RemoteSpaces['spaces']>, got: (list: RemoteSpaces[]) => void): Promise<void> {
  const names = computers.filter((c) => c.connected).map((c) => c.name)
  const found = new Map<string, RemoteSpaces['spaces']>()
  const tell = (): void => got(names.flatMap((computer) => (found.has(computer) ? [{ computer, spaces: found.get(computer)! }] : [])))
  tell()
  await Promise.all(
    names.map((name) =>
      ask(name).then(
        (spaces) => {
          found.set(name, spaces)
          tell()
        },
        () => undefined
      )
    )
  )
}

/** The value of an option of another computer. A path of this computer is its own value: it is absolute, so it never starts like this. */
const REMOTE_OPTION = 'computer:'
const remoteOption = (computer: string, path: string): string => `${REMOTE_OPTION}${JSON.stringify([computer, path])}`

export interface SpacesListViewProps {
  operator: Operator
  /** Every space of the user, hidden ones too (a listed path that is not among the visible ones reads `not available`). */
  spaces: readonly Space[]
  /** Slice 258h: the computers the link calls reach; absent or null: not known, so no row reads `not available` for its computer. */
  computers?: readonly LinkComputer[] | null
  /** Slice 258h: what `Add a space` offers of other computers. */
  remoteSpaces?: readonly RemoteSpaces[]
  /** The option chosen in `Add a space`, `''` for none. */
  choice: string
  busy: boolean
  error: string | null
  onChoice(path: string): void
  onAdd(path: string, computer?: string): void
  onRemove(path: string, computer?: string): void
  onAlwaysAllow(path: string, on: boolean, computer?: string): void
}

export function SpacesListView({ operator, spaces, computers = null, remoteSpaces = [], choice, busy, error, onChoice, onAdd, onRemove, onAlwaysAllow }: SpacesListViewProps): React.JSX.Element {
  const listed = spacesOf(operator)
  const visible = new Set(spaces.filter((s) => !s.hidden).map((s) => pathKey(s.path)))
  const options = availableSpaces(operator, spaces)
  const there = remoteSpaces.flatMap(({ computer, spaces: rows }) => rows.filter((r) => !listed.some((s) => sameSpace(s, r.path, computer))).map((r) => ({ ...r, computer, value: remoteOption(computer, r.path) })))
  // A choice whose option is gone (its computer dropped, its space hidden) is none: its value is never added as a path.
  const chosen = options.some((s) => s.path === choice) || there.some((o) => o.value === choice) ? choice : ''
  const add = (): void => {
    if (chosen === '') return
    const other = there.find((o) => o.value === chosen)
    if (other) onAdd(other.path, other.computer)
    else onAdd(chosen)
  }
  return (
    <div className="field op-spaces" role="group" aria-label="Spaces">
      <span className="label">Spaces</span>
      {listed.length === 0 && <p className="muted small">{`No spaces. ${operator.name} works only in its own folder.`}</p>}
      {listed.map((s) => {
        const name = spaceNameOf(s.path)
        const computer = s.computer
        const label = computer ? `${name} on ${computer}` : name
        const available = computer ? computerUp(computers, computer) : visible.has(pathKey(s.path))
        return (
          <div key={spaceRowKey(s)} className="op-space-row">
            <span className="op-space-name" title={computer ? `${s.path} on ${computer}` : s.path}>
              {computer ? `${name} · ${computer}` : name}
            </span>
            {!available && <span className="sch-pill">not available</span>}
            <label className="op-space-allow">
              <input type="checkbox" aria-label={`Always allow sessions in ${label}`} checked={s.alwaysAllow} disabled={busy} onChange={(e) => (computer ? onAlwaysAllow(s.path, e.target.checked, computer) : onAlwaysAllow(s.path, e.target.checked))} />
              <span>Always allow</span>
            </label>
            <button type="button" className="button" disabled={busy} onClick={() => (computer ? onRemove(s.path, computer) : onRemove(s.path))}>
              Remove
            </button>
          </div>
        )
      })}
      <div className="op-space-add">
        <select aria-label="Add a space" value={chosen} disabled={busy} onChange={(e) => onChoice(e.target.value)}>
          <option value="">Add a space</option>
          {options.map((s) => (
            <option key={s.path} value={s.path} title={s.path}>
              {s.name}
            </option>
          ))}
          {there.map((o) => (
            <option key={o.value} value={o.value} title={`${o.path} on ${o.computer}`}>
              {`${o.name} · ${o.computer}`}
            </option>
          ))}
        </select>
        <button type="button" className="button" disabled={busy || chosen === ''} onClick={add}>
          Add
        </button>
      </div>
      {error !== null && <p className="form-error">{error}</p>}
    </div>
  )
}

/** The three controls of the block, wired to `api.operators`: each passes the computer of its row. `added` runs after an add that went through. */
export function spaceHandlers(
  operators: Pick<DozerApi['operators'], 'addSpace' | 'removeSpace' | 'setAlwaysAllow'>,
  operatorId: string,
  run: (call: () => Promise<OperatorResult>, after?: () => void) => void,
  added: () => void
): Pick<SpacesListViewProps, 'onAdd' | 'onRemove' | 'onAlwaysAllow'> {
  return {
    onAdd: (path, computer) => run(() => operators.addSpace(operatorId, path, computer), added),
    onRemove: (path, computer) => run(() => operators.removeSpace(operatorId, path, computer)),
    onAlwaysAllow: (path, on, computer) => run(() => operators.setAlwaysAllow(operatorId, path, on, computer))
  }
}

/** The container: the user's spaces from the overview, the three calls, the error line. */
export function SpacesList({ operator }: { operator: Operator }): React.JSX.Element {
  const { spaces } = useOverview()
  const { status, loaded } = useRemote()
  // Slice 258h (B11.5): the operators shown while the window shows another computer are that computer's, and `remote.*` answers for this one.
  const local = loaded && !status.showsHost
  const [computers, setComputers] = useState<LinkComputer[] | null>(null)
  const [remoteSpaces, setRemoteSpaces] = useState<RemoteSpaces[]>([])
  useEffect(() => {
    if (!local) return
    let current = true
    let turn = 0
    const take = (list: LinkComputer[]): void => {
      const mine = ++turn
      setComputers(list)
      void loadRemoteSpaces(list, (name) => api.remote.linkSpaces(name), (found) => {
        if (current && mine === turn) setRemoteSpaces(found)
      })
    }
    const off = api.on('remote:link-computers', take)
    void api.remote
      .linkComputers()
      .then((list) => {
        if (current && turn === 0) take(list)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
    }
  }, [local])
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (call: () => Promise<OperatorResult>, after?: () => void): void => {
    setBusy(true)
    setError(null)
    void applySpaceCall(call).then((text) => {
      setError(text)
      if (text === null) after?.()
      setBusy(false)
    })
  }
  return (
    <SpacesListView
      operator={operator}
      spaces={spaces}
      computers={local ? computers : null}
      remoteSpaces={local ? remoteSpaces : []}
      choice={choice}
      busy={busy}
      error={error}
      onChoice={setChoice}
      {...spaceHandlers(api.operators, operator.id, run, () => setChoice(''))}
    />
  )
}
