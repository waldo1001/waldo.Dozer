import { appSettings, setAppSettings } from '../appSettings/instance'
import { parseSettingsChanges } from '../appSettings/validate'
import { getUsageMeter } from '../usage/instance'
import { BrowserWindow } from 'electron'
import { emitEvent, registerGroup } from './registry'

export function registerSettings(): void {
  registerGroup('settings', {
    get: async () => appSettings(),
    update: async (changes) => {
      const next = { ...appSettings(), ...parseSettingsChanges(changes) }
      setAppSettings(next)
      getUsageMeter().setEnabled(next.usageMeter)
      emitEvent(() => BrowserWindow.getAllWindows(), 'settings:changed', next)
      return next
    }
  })
}
