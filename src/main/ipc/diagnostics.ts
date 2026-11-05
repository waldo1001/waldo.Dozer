import { app } from 'electron'
import { checkClaudeBinary, checkSqlite } from '../platform/diagnostics'
import { registerGroup } from './registry'

export function registerDiagnostics(): void {
  registerGroup('diagnostics', {
    get: async () => ({
      appVersion: app.getVersion(),
      electron: process.versions.electron ?? 'unknown',
      sqlite: checkSqlite(),
      claudeBinary: await checkClaudeBinary(),
      fakeSdk: process.env['CLAUNES_FAKE_SDK'] === '1'
    })
  })
}
