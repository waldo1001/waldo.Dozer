import { appSettings, setAppSettings } from '../appSettings/instance'
import { parseSettingsChanges } from '../appSettings/validate'
import { setKeepAwakeEnabled } from '../keepAwake/instance'
import { setUpdateAuto } from '../updates/instance'
import { getUsageMeter } from '../usage/instance'
import { BrowserWindow, nativeTheme } from 'electron'
import { windowBackground } from '../../shared/themes'
import { emitEvent, registerGroup } from './registry'

/** B9: the colour behind a window's first frame follows the theme and macOS. */
export function applyWindowBackgrounds(): void {
  const color = windowBackground(appSettings().theme, nativeTheme.shouldUseDarkColors)
  for (const window of BrowserWindow.getAllWindows()) window.setBackgroundColor(color)
}

export function registerSettings(): void {
  registerGroup('settings', {
    get: async () => appSettings(),
    update: async (changes) => {
      const before = appSettings()
      const next = { ...before, ...parseSettingsChanges(changes) }
      setAppSettings(next)
      getUsageMeter().setEnabled(next.usageMeter)
      setKeepAwakeEnabled(next.keepAwake)
      if (next.autoUpdate !== before.autoUpdate) setUpdateAuto(next.autoUpdate)
      applyWindowBackgrounds()
      emitEvent(() => BrowserWindow.getAllWindows(), 'settings:changed', next)
      return next
    }
  })
}
