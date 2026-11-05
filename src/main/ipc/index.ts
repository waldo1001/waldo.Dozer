/**
 * One line per slice. Each `register*` function calls registerGroup for its API group.
 * Keep the imports in group order so parallel slices merge without conflicts.
 */
import { registerAuth } from './auth'
import { registerDiagnostics } from './diagnostics'
import { registerMcp } from './mcp'

export function registerAllIpc(): void {
  registerDiagnostics()
  // slice 02: registerProfiles()
  registerAuth()
  registerMcp()
  // slice 06: registerSessions()
  // slice 10: registerArchive()
}
