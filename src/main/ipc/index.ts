/**
 * One line per slice. Each `register*` function calls registerGroup for its API group.
 * Keep the imports in group order so parallel slices merge without conflicts.
 */
import { registerAccounts } from './accounts'
import { registerArchive } from './archive'
import { registerDiagnostics } from './diagnostics'
import { registerProfiles } from './profiles'
import { registerSessions } from './sessions'

export function registerAllIpc(): void {
  registerDiagnostics()
  registerAccounts()
  registerProfiles()
  registerSessions()
  registerArchive()
}
