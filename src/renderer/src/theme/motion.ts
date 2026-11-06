import type { AppSettings } from '../../../shared/contracts'

/** Slice 37c B16: moving effects run only when the setting is on, the window is focused and visible, and macOS Reduce motion is off. */
export interface MotionInputs {
  enabled: boolean
  reducedMotion: boolean
  focused: boolean
  visible: boolean
}

export function motionAllowed({ enabled, reducedMotion, focused, visible }: MotionInputs): boolean {
  return enabled && focused && visible && !reducedMotion
}

/** What the gate touches, so a test can fake it. */
export interface MotionGateDeps {
  root: { dataset: Record<string, string | undefined> }
  reducedMotion: { matches: boolean; addEventListener(type: 'change', listener: () => void): void }
  hasFocus(): boolean
  isVisible(): boolean
  onWindow(type: 'focus' | 'blur', listener: () => void): void
  onVisibility(listener: () => void): void
  getSettings(): Promise<Pick<AppSettings, 'themeAnimations'>>
  onSettingsChanged(listener: (settings: Pick<AppSettings, 'themeAnimations'>) => void): () => void
}

export interface MotionGate {
  start(): void
  isOn(): boolean
  /** Fires only when the answer changes. Returns the unsubscribe. */
  onChange(cb: (on: boolean) => void): () => void
}

export function createMotionGate(deps: MotionGateDeps): MotionGate {
  // Off until main has answered: a person who turned animations off never sees a frame of them at startup.
  let enabled = false
  let on = false
  const listeners = new Set<(on: boolean) => void>()

  function update(): void {
    const next = motionAllowed({ enabled, reducedMotion: deps.reducedMotion.matches, focused: deps.hasFocus(), visible: deps.isVisible() })
    deps.root.dataset['motion'] = next ? 'on' : 'off'
    if (next === on) return
    on = next
    for (const cb of [...listeners]) cb(next)
  }

  return {
    start() {
      update()
      // Without the bridge (or when it fails) the gate stays off and the page still works.
      try {
        deps.reducedMotion.addEventListener('change', update)
        deps.onWindow('focus', update)
        deps.onWindow('blur', update)
        deps.onVisibility(update)
        deps.onSettingsChanged((settings) => {
          enabled = settings.themeAnimations === true
          update()
        })
        void deps
          .getSettings()
          .then((settings) => {
            enabled = settings.themeAnimations === true
            update()
          })
          .catch(() => undefined)
      } catch {
        console.warn('Motion gate: could not reach the main process; moving effects stay off.')
      }
    },
    isOn: () => on,
    onChange(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    }
  }
}

let instance: MotionGate | undefined

/** Called by `startThemeRuntime`. Sets `data-motion="on"` or `"off"` on `documentElement`. */
export function startMotionGate(): void {
  instance = createMotionGate({
    root: document.documentElement,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)'),
    hasFocus: () => document.hasFocus(),
    isVisible: () => document.visibilityState === 'visible',
    onWindow: (type, cb) => window.addEventListener(type, cb),
    onVisibility: (cb) => document.addEventListener('visibilitychange', cb),
    getSettings: () => window.claunes.settings.get(),
    onSettingsChanged: (cb) => window.claunes.on('settings:changed', cb)
  })
  instance.start()
}

export function isMotionOn(): boolean {
  return instance?.isOn() ?? false
}

export function onMotionChange(cb: (on: boolean) => void): () => void {
  return instance?.onChange(cb) ?? (() => undefined)
}
