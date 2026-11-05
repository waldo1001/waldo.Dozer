/**
 * One line per slice. Each `register*` function calls registerGroup for its API group.
 * Keep the imports in group order so parallel slices merge without conflicts.
 */
import { registerArchive } from './archive'
import { registerAuth } from './auth'
import { registerDiagnostics } from './diagnostics'
import { registerProfiles } from './profiles'
import { registerMcp } from './mcp'
import { registerSessions } from './sessions'

export function registerAllIpc(): void {
  registerDiagnostics()
  registerProfiles()
  registerAuth()
  registerMcp()
  registerSessions()
  registerArchive()
}
