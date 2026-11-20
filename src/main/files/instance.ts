import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { BrowserWindow, shell } from 'electron'
import { emitEvent } from '../ipc/registry'
import { paths } from '../platform/paths'
import { getProfileStore } from '../profiles/instance'
import { isChatPath } from '../../shared/chat'
import { chatFolder } from '../sessions/chat'
import { sessionManager } from '../sessions/singleton'
import { spacesService } from '../spaces/instance'
import { createFilesService, type FilesService } from './service'
import { createSpaceFolderActions, type SpaceFolderActions } from './spaceFolder'
import { openFolderInVsCode } from './vscode'

let service: FilesService | undefined

/** The one files service of the app (slice 17b), created on first use so importing this module has no side effects. */
export function filesService(): FilesService {
  service ??= createFilesService({
    manager: sessionManager(),
    accounts: () => getProfileStore().listAccounts(),
    isChat: (path) => isChatPath(path, chatFolder()),
    home: homedir(),
    claunesHome: paths.home(),
    shell,
    openFolderInVsCode: (folder) => openFolderInVsCode(folder),
    fs,
    watch: (path, onEvent) => fs.watch(path, { persistent: false }, (eventType) => onEvent(eventType)),
    emit: (sessionId, path, deleted) => emitEvent(() => BrowserWindow.getAllWindows(), 'files:changed', { sessionId, path, deleted })
  })
  return service
}

let spaceFolder: SpaceFolderActions | undefined

/** Slice 89: Reveal and Open in VS Code for a listed space, lazy like the files service. */
export function spaceFolderActions(): SpaceFolderActions {
  spaceFolder ??= createSpaceFolderActions({
    spaces: () => spacesService().list(),
    isDirectory: (path) => {
      try {
        return fs.statSync(path).isDirectory()
      } catch {
        return false
      }
    },
    showItemInFolder: (path) => shell.showItemInFolder(path),
    openFolderInVsCode: (folder) => openFolderInVsCode(folder)
  })
  return spaceFolder
}

/** For quit: closes the watchers of a service that was ever used. */
export function closeFileWatchers(): void {
  service?.closeAll()
}
