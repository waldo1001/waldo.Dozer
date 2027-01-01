import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { remote: {}, on: () => () => undefined } }))
vi.mock('../src/renderer/src/workspace/SingleSession', () => ({ SingleSession: () => null }))

import { openingNote } from '../src/renderer/src/remote/RemoteSessionRoute'
import { summary } from './overviewHelpers'

// Slice 258h (F2): what the route of a session of another Mac reads while there is no session to show.
const note = (over: Partial<Parameters<typeof openingNote>[0]> = {}): string | null => openingNote({ linked: true, summary: null, state: 'open', name: 'Mini', ...over })

describe('openingNote', () => {
  it('an open computer that does not list the session says where to find it', () => {
    expect(note()).toBe('This session is not among the open sessions Mini shows here. It may be Done. Switch to Mini at the top of the sidebar to find it.')
  })

  it('a computer that cannot be reached says so', () => {
    expect(note({ state: 'unreachable' })).toBe('Not connected to Mini.')
  })

  it('while the list is still loading, and before the first answer, it keeps looking', () => {
    expect(note({ state: 'connecting' })).toBe('Looking for the session on Mini…')
    expect(note({ state: undefined })).toBe('Looking for the session on Mini…')
  })

  it('a session that arrives later is shown, and nothing reads before the target is set', () => {
    expect(note({ summary: summary({ id: 's1' }) })).toBeNull()
    expect(note({ state: 'unreachable', summary: summary({ id: 's1' }) })).toBeNull()
    expect(note({ linked: false })).toBe('')
    expect(note({ linked: false, summary: summary({ id: 's1' }) })).toBe('')
  })
})
