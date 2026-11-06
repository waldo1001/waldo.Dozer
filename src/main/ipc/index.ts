/**
 * One line per slice. Each `register*` function calls registerGroup for its API group.
 * Keep the imports in group order so parallel slices merge without conflicts.
 */
import { registerAccounts } from './accounts'
import { registerArchive } from './archive'
import { registerDiagnostics } from './diagnostics'
import { registerExtensions } from './extensions'
import { registerFiles } from './files'
import { registerPanel } from './panel'
import { registerProfiles } from './profiles'
import { registerSessions } from './sessions'
import { registerSettings } from './settings'
import { registerTerminal } from './terminal'
import { registerUsage } from './usage'

export function registerAllIpc(): void {
  registerDiagnostics()
  registerAccounts()
  registerProfiles()
  registerSessions()
  registerArchive()
  registerSettings()
  registerUsage()
  registerTerminal()
  registerExtensions()
  registerFiles()
  registerPanel()
}
