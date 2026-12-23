/**
 * One line per slice. Each `register*` function calls registerGroup for its API group.
 * Keep the imports in group order so parallel slices merge without conflicts.
 */
import { registerAccounts } from './accounts'
import { registerApp } from './app'
import { registerArchive } from './archive'
import { registerBrain } from './brain'
import { registerBrowser } from './browser'
import { registerDiagnostics } from './diagnostics'
import { registerExtensions } from './extensions'
import { registerFiles } from './files'
import { registerGit } from './git'
import { registerHelp } from './help'
import { registerOperators } from './operators'
import { registerPanel } from './panel'
import { registerProfiles } from './profiles'
import { registerRemote } from './remote'
import { registerSchedules } from './schedules'
import { registerSessions } from './sessions'
import { registerSettings } from './settings'
import { registerTerminal } from './terminal'
import { registerUpdates } from './updates'
import { registerUsage } from './usage'

export function registerAllIpc(): void {
  registerDiagnostics()
  registerAccounts()
  registerProfiles()
  registerSessions()
  registerArchive()
  registerSettings()
  registerUsage()
  registerUpdates()
  registerTerminal()
  registerExtensions()
  registerFiles()
  registerPanel()
  registerGit()
  registerSchedules()
  registerOperators()
  registerBrain()
  registerBrowser()
  registerRemote()
  registerHelp()
  registerApp()
}
