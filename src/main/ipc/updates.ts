import { app } from 'electron'
import type { ClaunesApi } from '../../shared/contracts'
import { updateService } from '../updates/instance'
import type { UpdateService } from '../updates/service'
import { registerGroup } from './registry'

/** Slice 50. Without a service (before start) the copy counts as unsupported. */
export function updatesHandlers(service: () => UpdateService | undefined): ClaunesApi['updates'] {
  return {
    status: async () => service()?.status() ?? { kind: 'unsupported' },
    check: async () => {
      await service()?.check(true)
    },
    restart: async () => {
      const s = service()
      if (!s) throw new Error('No update is ready.')
      s.requestRestart()
      // Through the quit guard: busy sessions get the dialog (decision 22); the helper starts at will-quit.
      app.quit()
    }
  }
}

export function registerUpdates(): void {
  registerGroup('updates', updatesHandlers(updateService))
}
