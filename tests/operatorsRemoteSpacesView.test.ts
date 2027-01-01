import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator, Space, OperatorResult } from '../src/shared/contracts'
import type { LinkComputer } from '../src/shared/remoteLinks'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: {}, remote: {}, on: () => () => undefined } }))

import { SpacesListView, availableSpaces, loadRemoteSpaces, spaceHandlers, type SpacesListViewProps } from '../src/renderer/src/operators/reach/SpacesList'

// Slice 258h (B11.5): the operator's screen with spaces of other computers.
const at = '2027-01-01T08:00:00.000Z'
const op = (over: Partial<Operator> = {}): Operator => ({ id: 'o1', name: 'Tank', icon: null, color: null, profileId: 'p1', homePath: '/h/tank', homeKind: 'dozer', instructions: '', showFiles: false, createdAt: at, removedAt: null, ...over })
const space = (path: string): Space => ({ path, name: path.split('/').pop() ?? path, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], hidden: false }) as unknown as Space
const mini: LinkComputer = { name: 'Mini', connected: true, note: null }
const noop = (): void => undefined
const props = (over: Partial<SpacesListViewProps> = {}): SpacesListViewProps => ({ operator: op(), spaces: [], choice: '', busy: false, error: null, onChoice: noop, onAdd: noop, onRemove: noop, onAlwaysAllow: noop, ...over })
const both = op({ spaces: [{ path: '/p', alwaysAllow: false, addedAt: at }, { path: '/p', computer: 'Mini', alwaysAllow: false, addedAt: at }] })

type Props = { onClick?: () => void; onChange?: (e: { target: { checked: boolean; value: string } }) => void; children?: ReactNode; 'aria-label'?: string; value?: string; className?: string }
function find(node: ReactNode, test: (el: ReactElement<Props>) => boolean, out: ReactElement<Props>[] = []): ReactElement<Props>[] {
  if (Array.isArray(node)) node.forEach((n) => find(n, test, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<Props>
    if (typeof el.type === 'string' && test(el)) out.push(el)
    find(el.props.children, test, out)
  }
  return out
}
const render = (over: Partial<SpacesListViewProps>): string => renderToStaticMarkup(createElement(SpacesListView, props(over)))

describe('the picker (B11.5)', () => {
  const remoteSpaces = [{ computer: 'Mini', spaces: [{ name: 'web', path: '/w/web' }, { name: 'api', path: '/p' }] }]

  it('shows the spaces of a connected computer as <space> · <computer>, without the ones already listed for it', () => {
    const out = render({ spaces: [space('/w/here')], remoteSpaces })
    expect(out).toContain('>here</option>')
    expect(out).toContain('>web · Mini</option>')
    expect(out).toContain('>api · Mini</option>')
    const listed = render({ operator: both, remoteSpaces })
    expect(listed).toContain('>web · Mini</option>')
    expect(listed).not.toContain('>api · Mini</option>')
  })

  it('Add hands a space of another computer with its computer, one of this computer without', () => {
    const onAdd = vi.fn()
    const picker = (choice: string): ReactNode => SpacesListView(props({ spaces: [space('/w/here')], remoteSpaces, choice, onAdd }))
    const options = find(picker(''), (e) => e.type === 'option').map((e) => e.props.value!)
    for (const value of [options[2]!, options[1]!]) find(picker(value), (e) => e.type === 'button' && e.props.children === 'Add')[0]!.props.onClick!()
    expect(onAdd.mock.calls).toEqual([['/w/web', 'Mini'], ['/w/here']])
  })

  it('availableSpaces still offers a space here whose path is listed for another computer', () => {
    const tank = op({ spaces: [{ path: '/p', computer: 'Mini', alwaysAllow: false, addedAt: at }] })
    expect(availableSpaces(tank, [space('/p')]).map((s) => s.path)).toEqual(['/p'])
  })

  it('loadRemoteSpaces asks the connected computers only; one that fails offers nothing', async () => {
    const got: unknown[] = []
    const asked: string[] = []
    await loadRemoteSpaces(
      [mini, { name: 'Old', connected: false, note: null }, { name: 'Off', connected: true, note: null }],
      async (name) => {
        asked.push(name)
        if (name === 'Off') throw new Error('switched off')
        return [{ name: 'web', path: '/w/web' }]
      },
      (list) => got.push(list)
    )
    expect(asked).toEqual(['Mini', 'Off'])
    expect(got.at(-1)).toEqual([{ computer: 'Mini', spaces: [{ name: 'web', path: '/w/web' }] }])
  })
})

describe('a row of another computer (B11.5)', () => {
  it('shows · <computer> after the name; not available only while it is not connected', () => {
    const tank = op({ spaces: [{ path: '/w/web', computer: 'Mini', alwaysAllow: false, addedAt: at }] })
    const up = render({ operator: tank, computers: [mini] })
    expect(up).toMatch(/>web · Mini<\/span>/)
    expect(up).not.toContain('not available')
    expect(render({ operator: tank, computers: [{ ...mini, connected: false }] })).toContain('not available')
    expect(render({ operator: tank, computers: [] })).toContain('not available')
    expect(render({ operator: tank, computers: [{ ...mini, name: 'MINI' }] })).not.toContain('not available')
    // not known (before the first answer, or while the window shows a host): no pill
    expect(render({ operator: tank })).not.toContain('not available')
  })

  it('with the same path here and on Mini each row acts on its own entry only, and has its own key', () => {
    const onRemove = vi.fn()
    const onAlwaysAllow = vi.fn()
    const tree = SpacesListView(props({ operator: both, spaces: [space('/p')], computers: [mini], onRemove, onAlwaysAllow }))
    const rows = find(tree, (e) => e.props.className === 'op-space-row')
    expect(rows).toHaveLength(2)
    expect(new Set(rows.map((r) => r.key)).size).toBe(2)
    for (const row of rows) {
      find(row, (e) => e.type === 'button' && e.props.children === 'Remove')[0]!.props.onClick!()
      find(row, (e) => e.type === 'input')[0]!.props.onChange!({ target: { checked: true, value: '' } })
    }
    expect(onRemove.mock.calls).toEqual([['/p'], ['/p', 'Mini']])
    expect(onAlwaysAllow.mock.calls).toEqual([['/p', true], ['/p', true, 'Mini']])
    expect(find(tree, (e) => e.type === 'input').map((e) => e.props['aria-label'])).toEqual(['Always allow sessions in p', 'Always allow sessions in p on Mini'])
  })
})

describe('spaceHandlers (B11.5, the wiring of the container)', () => {
  it('passes the computer of a row to every call, and none for a row of this computer', async () => {
    const ok = { ok: true, operator: op() } as OperatorResult
    const operators = { addSpace: vi.fn(async () => ok), removeSpace: vi.fn(async () => ok), setAlwaysAllow: vi.fn(async () => ok) }
    const added = vi.fn()
    const handlers = spaceHandlers(operators, 'o1', (call, after) => void call().then(() => after?.()), added)
    handlers.onAlwaysAllow('/p', true, 'Mini')
    handlers.onAlwaysAllow('/p', false)
    handlers.onRemove('/p', 'Mini')
    handlers.onRemove('/p')
    handlers.onAdd('/p', 'Mini')
    expect(operators.setAlwaysAllow.mock.calls).toEqual([['o1', '/p', true, 'Mini'], ['o1', '/p', false, undefined]])
    expect(operators.removeSpace.mock.calls).toEqual([['o1', '/p', 'Mini'], ['o1', '/p', undefined]])
    expect(operators.addSpace.mock.calls).toEqual([['o1', '/p', 'Mini']])
    await vi.waitFor(() => expect(added).toHaveBeenCalledTimes(1))
  })
})

describe('a choice whose option is gone', () => {
  it('is cleared: nothing is added and the computer option is not read as a path of this computer', () => {
    const onAdd = vi.fn()
    const gone = 'computer:["Mini","/p"]'
    const tree = SpacesListView(props({ choice: gone, remoteSpaces: [], onAdd }))
    expect(find(tree, (e) => e.type === 'select')[0]!.props.value).toBe('')
    const add = find(tree, (e) => e.type === 'button' && e.props.children === 'Add')[0]!
    expect((add.props as { disabled?: boolean }).disabled).toBe(true)
    add.props.onClick!()
    expect(onAdd).not.toHaveBeenCalled()
  })
})
