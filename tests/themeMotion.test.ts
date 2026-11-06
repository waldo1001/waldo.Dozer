import { describe, expect, it } from 'vitest'
import { createMotionGate, motionAllowed } from '../src/renderer/src/theme/motion'

describe('motionAllowed (slice 37c B16)', () => {
  it('1. over all 16 inputs it is true only for enabled, focused, visible and not reduced', () => {
    let trues = 0
    for (let bits = 0; bits < 16; bits++) {
      const input = { enabled: !!(bits & 1), reducedMotion: !!(bits & 2), focused: !!(bits & 4), visible: !!(bits & 8) }
      const expected = input.enabled && input.focused && input.visible && !input.reducedMotion
      expect(motionAllowed(input), JSON.stringify(input)).toBe(expected)
      if (expected) trues++
    }
    expect(trues).toBe(1)
  })
})

function harness(init: { enabled?: boolean; reduced?: boolean; focused?: boolean; visible?: boolean }) {
  const state = { reduced: init.reduced ?? false, focused: init.focused ?? true, visible: init.visible ?? true }
  const root = { dataset: {} as Record<string, string | undefined> }
  const mediaListeners: (() => void)[] = []
  const windowListeners: Record<string, (() => void)[]> = {}
  const visibilityListeners: (() => void)[] = []
  const settingsListeners: ((s: { themeAnimations: boolean }) => void)[] = []
  let answer: (s: { themeAnimations: boolean }) => void = () => undefined
  const gate = createMotionGate({
    root,
    reducedMotion: { get matches() { return state.reduced }, addEventListener: (_t: 'change', cb: () => void) => void mediaListeners.push(cb) },
    hasFocus: () => state.focused,
    isVisible: () => state.visible,
    onWindow: (type, cb) => void (windowListeners[type] ??= []).push(cb),
    onVisibility: (cb) => void visibilityListeners.push(cb),
    getSettings: () => new Promise((resolve) => void (answer = resolve)),
    onSettingsChanged: (cb) => {
      settingsListeners.push(cb)
      return () => undefined
    }
  })
  const events: boolean[] = []
  gate.onChange((on) => events.push(on))
  return {
    gate, root, events, state,
    answer: (themeAnimations: boolean) => answer({ themeAnimations }),
    setting: (themeAnimations: boolean) => settingsListeners.forEach((l) => l({ themeAnimations })),
    fire: (type: 'focus' | 'blur') => windowListeners[type]?.forEach((l) => l()),
    media: () => mediaListeners.forEach((l) => l()),
    visibility: () => visibilityListeners.forEach((l) => l())
  }
}

describe('motion gate (slice 37c B16)', () => {
  it('2. stays off until main has answered the setting, then data-motion follows the inputs', async () => {
    const h = harness({})
    h.gate.start()
    expect(h.root.dataset['motion']).toBe('off')
    h.answer(true)
    await Promise.resolve()
    expect(h.root.dataset['motion']).toBe('on')
    expect(h.gate.isOn()).toBe(true)
    expect(h.events).toEqual([true])
  })

  it('3. blur, hidden, reduced motion and the setting each switch it off, and back on', async () => {
    const h = harness({})
    h.gate.start()
    h.answer(true)
    await Promise.resolve()
    h.state.focused = false
    h.fire('blur')
    expect(h.root.dataset['motion']).toBe('off')
    h.state.focused = true
    h.fire('focus')
    expect(h.root.dataset['motion']).toBe('on')
    h.state.visible = false
    h.visibility()
    expect(h.root.dataset['motion']).toBe('off')
    h.state.visible = true
    h.visibility()
    h.state.reduced = true
    h.media()
    expect(h.root.dataset['motion']).toBe('off')
    h.state.reduced = false
    h.media()
    expect(h.root.dataset['motion']).toBe('on')
    h.setting(false)
    expect(h.root.dataset['motion']).toBe('off')
    h.setting(true)
    expect(h.root.dataset['motion']).toBe('on')
  })

  it('4. a change that leaves the answer as it was notifies nobody', async () => {
    const h = harness({})
    h.gate.start()
    h.answer(true)
    await Promise.resolve()
    h.events.length = 0
    h.fire('focus')
    h.setting(true)
    expect(h.events).toEqual([])
  })
})
