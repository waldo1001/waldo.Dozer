import { describe, expect, it } from 'vitest'
import { InvalidTransition, canTransition, needsMe, transition } from '../src/shared/sessionState'
import type { SessionStatus } from '../src/shared/contracts'

const ALL: SessionStatus[] = ['working', 'waiting', 'idle', 'error', 'interrupted', 'done']

describe('transition', () => {
  it('turn_started (slice 98): idle goes to working, nothing else may start a follow-up turn', () => {
    expect(transition('idle', 'turn_started')).toBe('working')
    for (const from of ['working', 'waiting', 'error', 'interrupted', 'done'] as const) expect(canTransition(from, 'turn_started')).toBe(false)
  })
  it('starts work on send from every resting state', () => {
    for (const from of ['idle', 'error', 'interrupted', 'done'] as const) expect(transition(from, 'send')).toBe('working')
  })
  it('keeps working when a message is queued', () => {
    expect(transition('working', 'send')).toBe('working')
  })
  it('refuses send while waiting on a permission', () => {
    expect(() => transition('waiting', 'send')).toThrow(InvalidTransition)
  })
  it('waits on a permission request and resumes on the answer', () => {
    expect(transition('working', 'permission_requested')).toBe('waiting')
    expect(transition('waiting', 'permission_answered')).toBe('working')
  })
  it('only asks permission while working', () => {
    for (const from of ALL.filter((s) => s !== 'working')) expect(canTransition(from, 'permission_requested')).toBe(false)
  })
  it('finishes a turn to idle, also from waiting after a deny with interrupt', () => {
    expect(transition('working', 'turn_finished')).toBe('idle')
    expect(transition('waiting', 'turn_finished')).toBe('idle')
  })
  it('fails a turn to error', () => {
    expect(transition('working', 'turn_failed')).toBe('error')
    expect(transition('waiting', 'turn_failed')).toBe('error')
  })
  it('treats a process exit mid-turn as an error and otherwise as nothing', () => {
    expect(transition('working', 'process_exited')).toBe('error')
    expect(transition('idle', 'process_exited')).toBe('idle')
    expect(transition('done', 'process_exited')).toBe('done')
  })
  it('stops to idle on interrupt', () => {
    expect(transition('working', 'interrupt')).toBe('idle')
    expect(transition('waiting', 'interrupt')).toBe('idle')
  })
  it('marks active sessions interrupted on quit and leaves the rest (decision 22)', () => {
    expect(transition('working', 'app_quit')).toBe('interrupted')
    expect(transition('waiting', 'app_quit')).toBe('interrupted')
    expect(transition('idle', 'app_quit')).toBe('idle')
  })
  it('allows Done only when nothing runs (decision 27)', () => {
    expect(transition('idle', 'mark_done')).toBe('done')
    expect(() => transition('working', 'mark_done')).toThrow(InvalidTransition)
    expect(() => transition('waiting', 'mark_done')).toThrow(InvalidTransition)
  })
})

describe('needsMe', () => {
  it('lists waiting sessions and unread idle ones (decision 20)', () => {
    expect(needsMe('waiting', false)).toBe(true)
    expect(needsMe('idle', true)).toBe(true)
    expect(needsMe('idle', false)).toBe(false)
    expect(needsMe('working', true)).toBe(false)
    expect(needsMe('done', true)).toBe(false)
  })
})
