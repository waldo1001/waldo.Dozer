import { describe, expect, it, vi } from 'vitest'
import { confirmLeave, leaveAnswer } from '../src/main/browser/leaveDialog'

// Slice 148 (B7): the Leave or Stay dialog of waldo's toolbar, and what a test copy answers instead.

describe('leaveAnswer (D1)', () => {
  it('D1: a test copy answers Stay unless CLAUNES_BROWSER_LEAVE is leave; outside a test copy there is no answer', () => {
    expect(leaveAnswer({ CLAUNES_TEST_COPY: '1' })).toBe(false)
    expect(leaveAnswer({ CLAUNES_TEST_COPY: '1', CLAUNES_BROWSER_LEAVE: 'leave' })).toBe(true)
    expect(leaveAnswer({ CLAUNES_TEST_COPY: '1', CLAUNES_BROWSER_LEAVE: 'stay' })).toBe(false)
    expect(leaveAnswer({ CLAUNES_FAKE_SDK: '1' })).toBe(false)
    expect(leaveAnswer({})).toBeNull()
    expect(leaveAnswer({ CLAUNES_BROWSER_LEAVE: 'leave' })).toBeNull()
  })
})

describe('confirmLeave (D2, D3)', () => {
  const box = { type: 'question', message: 'Leave this page?', detail: 'Changes you made may not be saved.', buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1, noLink: true }

  it('D2: outside a test copy it shows the box once over the parent; Leave (0) is true, Stay (1) is false', async () => {
    const parent = { id: 7 } as never
    const leave = vi.fn(async () => ({ response: 0 }))
    expect(await confirmLeave(parent, {}, leave)).toBe(true)
    expect(leave).toHaveBeenCalledTimes(1)
    expect(leave).toHaveBeenCalledWith(parent, box)
    const stay = vi.fn(async () => ({ response: 1 }))
    expect(await confirmLeave(undefined, {}, stay)).toBe(false)
    expect(stay).toHaveBeenCalledWith(undefined, box)
  })

  it('D3: in a test copy nothing is shown', async () => {
    const show = vi.fn(async () => ({ response: 0 }))
    expect(await confirmLeave(undefined, { CLAUNES_TEST_COPY: '1' }, show)).toBe(false)
    expect(await confirmLeave(undefined, { CLAUNES_TEST_COPY: '1', CLAUNES_BROWSER_LEAVE: 'leave' }, show)).toBe(true)
    expect(show).not.toHaveBeenCalled()
  })
})
