import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { badgeCount, catchUpNotice, localNotifyAllowed } from '../src/main/remote/remoteNotices'
import type { SessionId, SessionSummary } from '../src/shared/contracts'
import { localWaitingText } from '../src/renderer/src/remote/remoteModel'
import { summary } from './overviewHelpers'

const waiting = (id: string): SessionSummary => summary({ id, status: 'waiting', waitingKind: 'permission' })
const working = (id: string): SessionSummary => summary({ id, status: 'working' })

describe('localNotifyAllowed (122f, B6.7)', () => {
  it('is true only while the window shows this Mac and no client is attached to it', () => {
    expect(localNotifyAllowed({ showsHost: false, hostClients: 0 })).toBe(true)
    expect(localNotifyAllowed({ showsHost: true, hostClients: 0 })).toBe(false)
    expect(localNotifyAllowed({ showsHost: false, hostClients: 1 })).toBe(false)
    expect(localNotifyAllowed({ showsHost: true, hostClients: 2 })).toBe(false)
  })
})

describe('badgeCount (122f, B6.7)', () => {
  it('counts this Mac plus, while showsHost, the host', () => {
    const local = [waiting('a'), working('b')]
    const host = [waiting('c'), waiting('d')]
    expect(badgeCount(local, host, true)).toBe(3)
    expect(badgeCount(local, host, false)).toBe(1)
  })
})

describe('catchUpNotice (122f, B6.8)', () => {
  const before = new Map<SessionId, SessionSummary>([
    ['old', waiting('old')],
    ['w', working('w')]
  ])
  it('counts the sessions that wait now and did not before', () => {
    const now = [waiting('old'), waiting('w'), waiting('n1'), waiting('n2'), working('x')]
    expect(catchUpNotice(before, now, 'Mini')).toEqual({ title: 'Claunes Agents', body: '3 sessions on Mini need you' })
  })
  it('one session reads in the singular', () => {
    expect(catchUpNotice(before, [waiting('n1')], 'Mini')).toEqual({ title: 'Claunes Agents', body: '1 session on Mini needs you' })
  })
  it('none gives null, and a session that already waited is not counted', () => {
    expect(catchUpNotice(before, [waiting('old'), working('w')], 'Mini')).toBeNull()
    expect(catchUpNotice(new Map(), [], 'Mini')).toBeNull()
  })
})

describe('localWaitingText (122f, B6.7)', () => {
  it('is null for none, singular for one, plural otherwise', () => {
    expect(localWaitingText(0)).toBeNull()
    expect(localWaitingText(1)).toBe('1 session on this Mac needs you')
    expect(localWaitingText(4)).toBe('4 sessions on this Mac need you')
  })
})

describe('sources (122f, B6.6, B6.7)', () => {
  const src = (p: string): string => readFileSync(join(__dirname, '..', 'src', p), 'utf8')
  it('useSessionEvents listens to remote:status', () => {
    expect(src('renderer/src/chat/useSessionEvents.ts')).toContain('remote:status')
  })
  it('HostSwitch shows the local waiting line and the runtime uses the pure rules', () => {
    expect(src('renderer/src/remote/HostSwitch.tsx')).toContain('localWaitingText(')
    const runtime = src('main/overview/runtime.ts')
    for (const word of ['localNotifyAllowed(', 'badgeCount(', 'catchUpNotice(']) expect(runtime).toContain(word)
  })
})
