import { describe, expect, it, vi } from 'vitest'
import { createApi, isApiChannel } from '../src/shared/ipc'

describe('isApiChannel', () => {
  it('accepts group:method', () => {
    expect(isApiChannel('profiles:list')).toBe(true)
  })
  it.each(['event:x', 'profiles', 'profiles:', 'nope:list', 'profiles:list:extra', ''])('refuses %s', (channel) => {
    expect(isApiChannel(channel)).toBe(false)
  })
})

describe('createApi', () => {
  it('invokes group:method with the arguments, also for methods added later', async () => {
    const invoke = vi.fn(async () => 'ok')
    const api = createApi({ invoke, on: () => () => undefined })
    await expect(api.profiles.delete('p1')).resolves.toBe('ok')
    expect(invoke).toHaveBeenCalledWith('profiles:delete', 'p1')
  })
  it('passes event subscriptions to the bridge', () => {
    const off = (): void => undefined
    const on = vi.fn(() => off)
    const api = createApi({ invoke: vi.fn(), on })
    expect(api.on('session:summary', () => undefined)).toBe(off)
    expect(on).toHaveBeenCalledWith('session:summary', expect.any(Function))
  })
})
