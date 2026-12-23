import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator, Space } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { addSpace: vi.fn(), removeSpace: vi.fn(), setAlwaysAllow: vi.fn() }, on: () => () => undefined } }))

import { SpacesListView, applySpaceCall, availableSpaces, type SpacesListViewProps } from '../src/renderer/src/operators/reach/SpacesList'

// Slice 212b (B8.1): the Spaces block of the operator's screen.
const op = (over: Partial<Operator> = {}): Operator => ({
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: '/h/tank',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null,
  ...over
})
const space = (path: string, over: Partial<Space> = {}): Space => ({ path, name: path.split('/').pop() ?? path, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], hidden: false, ...over }) as Space
const noop = (): void => undefined
const props = (over: Partial<SpacesListViewProps> = {}): SpacesListViewProps => ({ operator: op(), spaces: [], choice: '', busy: false, error: null, onChoice: noop, onAdd: noop, onRemove: noop, onAlwaysAllow: noop, ...over })

type Props = { onClick?: () => void; onChange?: (e: { target: { checked: boolean; value: string } }) => void; disabled?: boolean; children?: ReactNode; 'aria-label'?: string; type?: string }
function find(node: ReactNode, test: (el: ReactElement<Props>) => boolean, out: ReactElement<Props>[] = []): ReactElement<Props>[] {
  if (Array.isArray(node)) node.forEach((n) => find(n, test, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<Props>
    if (typeof el.type === 'string' && test(el)) out.push(el)
    find(el.props.children, test, out)
  }
  return out
}

describe('SpacesListView (B8.1)', () => {
  it('an empty list reads No spaces. <name> works only in its own folder.', () => {
    const out = renderToStaticMarkup(createElement(SpacesListView, props()))
    expect(out).toContain('>Spaces<')
    expect(out).toContain('No spaces. Tank works only in its own folder.')
  })

  it('a row shows the name, the path as title, Always allow and Remove; a missing space shows not available', () => {
    const tank = op({ spaces: [{ path: '/work/Test-Space', alwaysAllow: true, addedAt: '2026-12-23T08:00:00.000Z' }, { path: '/work/Gone', alwaysAllow: false, addedAt: '2026-12-23T08:00:00.000Z' }] })
    const out = renderToStaticMarkup(createElement(SpacesListView, props({ operator: tank, spaces: [space('/work/Test-Space')] })))
    expect(out).toContain('title="/work/Test-Space"')
    expect(out).toContain('>Test-Space<')
    expect(out).toContain('aria-label="Always allow sessions in Test-Space"')
    expect(out).toMatch(/aria-label="Always allow sessions in Test-Space"[^>]*checked=""|checked=""[^>]*aria-label="Always allow sessions in Test-Space"/)
    expect(out.match(/not available/g)).toHaveLength(1)
    expect(out.match(/>Remove</g)).toHaveLength(2)
    expect(out).not.toContain('No spaces.')
  })

  it('Add a space lists the spaces that are not hidden and not on the list; Add is disabled without a choice', () => {
    const tank = op({ spaces: [{ path: '/work/a', alwaysAllow: false, addedAt: '2026-12-23T08:00:00.000Z' }] })
    const all = [space('/work/a/'), space('/work/b'), space('/work/c', { hidden: true })]
    expect(availableSpaces(tank, all).map((s) => s.path)).toEqual(['/work/b'])
    // by name (B8.1), not in the order of the sidebar: an open-session space comes first in the input
    const mixed = [space('/work/zeta', { active: [{ id: 's' }] as Space['active'] }), space('/work/Beta'), space('/work/alpha'), space('/other/alpha')]
    expect(availableSpaces(op(), mixed).map((s) => s.path)).toEqual(['/other/alpha', '/work/alpha', '/work/Beta', '/work/zeta'])
    const out = renderToStaticMarkup(createElement(SpacesListView, props({ operator: tank, spaces: all })))
    expect(out).toContain('Add a space')
    expect(out).toContain('>b<')
    expect(out).not.toContain('>c<')
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Add<\/button>/)
    const chosen = renderToStaticMarkup(createElement(SpacesListView, props({ operator: tank, spaces: all, choice: '/work/b' })))
    expect(chosen).not.toMatch(/<button[^>]*disabled=""[^>]*>Add<\/button>/)
  })

  it('the checkbox, Remove and Add hand the path to their callbacks', () => {
    const tank = op({ spaces: [{ path: '/work/a', alwaysAllow: false, addedAt: '2026-12-23T08:00:00.000Z' }] })
    const onAlwaysAllow = vi.fn()
    const onRemove = vi.fn()
    const onAdd = vi.fn()
    const tree = SpacesListView(props({ operator: tank, spaces: [space('/work/a'), space('/work/b')], choice: '/work/b', onAlwaysAllow, onRemove, onAdd }))
    find(tree, (e) => e.props['aria-label'] === 'Always allow sessions in a')[0]?.props.onChange?.({ target: { checked: true, value: '' } })
    expect(onAlwaysAllow).toHaveBeenCalledWith('/work/a', true)
    find(tree, (e) => e.type === 'button' && e.props.children === 'Remove')[0]?.props.onClick?.()
    expect(onRemove).toHaveBeenCalledWith('/work/a')
    find(tree, (e) => e.type === 'button' && e.props.children === 'Add')[0]?.props.onClick?.()
    expect(onAdd).toHaveBeenCalledWith('/work/b')
  })

  it('an error shows in form-error under the block', () => {
    expect(renderToStaticMarkup(createElement(SpacesListView, props({ error: 'That folder is not one of your spaces.' })))).toContain('<p class="form-error">That folder is not one of your spaces.</p>')
  })
})

describe('applySpaceCall (B8.1)', () => {
  it('returns null on ok, the error text on a refusal, and the friendly text on a throw', async () => {
    await expect(applySpaceCall(async () => ({ ok: true, operator: op() }))).resolves.toBeNull()
    await expect(applySpaceCall(async () => ({ ok: false, error: 'Tank already has this space.' }))).resolves.toBe('Tank already has this space.')
    await expect(applySpaceCall(async () => { throw new Error("Error invoking remote method 'x': Error: boom") })).resolves.toBe('boom')
  })
})
