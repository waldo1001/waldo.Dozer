import { describe, expect, it } from 'vitest'
import type { Profile, Space } from '../src/shared/contracts'
import type { RemoteOpenGroup } from '../src/shared/remote'
import { menuItemState, preselectProfile, resolveFolder } from '../src/renderer/src/remote/startOnHostModel'

/** Slice 135b: the rules of the start-on-another-Mac dialog, pure. */

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/l/${name}`, name, lastActivityAt: '2026-11-01T00:00:00.000Z', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over }
}
const mini = (name: string, over: Partial<Space> = {}): Space => space(name, { path: `/r/${name}`, ...over })
const link = (remotePath: string) => ({ spacePath: '/l/x', hostId: 'h1', remotePath, updatedAt: 't' })
const profile = (id: string): Profile => ({ id, name: id }) as unknown as Profile
const yes = async (): Promise<boolean> => true
const no = async (): Promise<boolean> => false

describe('slice 135b: resolveFolder', () => {
  it('S1: a remembered folder that still exists is used', async () => {
    expect(await resolveFolder(space('x'), 'h1', 'MacMini1', [link('/r/x')], [], yes)).toEqual({ kind: 'folder', path: '/r/x' })
  })

  it('S2: a remembered folder that is gone opens the picker with a note', async () => {
    expect(await resolveFolder(space('x'), 'h1', 'MacMini1', [link('/r/x')], [], no)).toEqual({ kind: 'pick', note: '/r/x is no longer on MacMini1.' })
  })

  it('S3: no link: the mini space with the same origin', async () => {
    const r = await resolveFolder(space('x', { originKey: 'g/a/x' }), 'h1', 'MacMini1', [], [mini('other', { originKey: 'g/a/x' })], yes)
    expect(r).toEqual({ kind: 'folder', path: '/r/other' })
  })

  it('S4: no origin match: one mini space of the same name, two or none pick', async () => {
    expect(await resolveFolder(space('x'), 'h1', 'MacMini1', [], [mini('x')], yes)).toEqual({ kind: 'folder', path: '/r/x' })
    const two = [mini('x'), mini('x', { path: '/r2/x' })]
    expect(await resolveFolder(space('x'), 'h1', 'MacMini1', [], two, yes)).toEqual({ kind: 'pick', note: null })
    expect(await resolveFolder(space('x'), 'h1', 'MacMini1', [], [], yes)).toEqual({ kind: 'pick', note: null })
  })

  it('S4b: a link of another host does not apply', async () => {
    const other = { ...link('/r/zzz'), hostId: 'h2' }
    expect(await resolveFolder(space('x'), 'h1', 'MacMini1', [other], [], no)).toEqual({ kind: 'pick', note: null })
  })
})

describe('slice 135b: preselectProfile', () => {
  const p1 = profile('p1')
  const p2 = profile('p2')
  it('S5: default first, else last, else null', () => {
    expect(preselectProfile('/r/x', [mini('x', { defaultProfileId: 'p2', lastProfileId: 'p1' })], [p1, p2])).toBe('p2')
    expect(preselectProfile('/r/x', [mini('x', { defaultProfileId: 'p9', lastProfileId: 'p1' })], [p1, p2])).toBe('p1')
    expect(preselectProfile('/r/x', [mini('x', { defaultProfileId: 'p9', lastProfileId: 'p8' })], [p1, p2])).toBeNull()
    expect(preselectProfile('/r/none', [mini('x', { defaultProfileId: 'p2' })], [p1, p2])).toBeNull()
  })
})

describe('slice 135b: menuItemState', () => {
  const g = (state: RemoteOpenGroup['state']): RemoteOpenGroup => ({ hostId: 'h1', name: 'MacMini1', state, sessions: [], more: 0 })
  it('S6: open enables; unreachable, connecting and a missing group disable with a reason', () => {
    expect(menuItemState(g('open'), 'MacMini1')).toEqual({ enabled: true, title: null })
    expect(menuItemState(g('unreachable'), 'MacMini1')).toEqual({ enabled: false, title: 'MacMini1 is not reachable.' })
    expect(menuItemState(g('connecting'), 'MacMini1')).toEqual({ enabled: false, title: 'Connecting to MacMini1…' })
    expect(menuItemState(undefined, 'MacMini1')).toEqual({ enabled: false, title: 'MacMini1 is not reachable.' })
  })
})
