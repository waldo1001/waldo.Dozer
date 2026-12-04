import * as nodeFs from 'node:fs'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { BrowserWindow, dialog, shell } from 'electron'
import { projectsRepo, sessionsRepo } from '../db'
import { refusedRoots } from '../files/service'
import { getQuitGuard } from '../overview/runtime'
import { setViewedSession, setVisibleSessions } from '../overview/viewed'
import { chatFolder } from '../sessions/chat'
import { savePictureCopy } from '../sessions/codex/pictures'
import { parseAnswer, parseAttachments, parseCodexMode, parseCopilotMode, parseEffort, parseId, parseIdList, parseMode, parseNewChatRequest, parseNewSessionRequest, parseText } from '../sessions/validate'
import { isGrantedPath, pickFiles } from '../sessions/pickFiles'
import { sessionManager } from '../sessions/singleton'
import { deleteSpace, spacesService } from '../spaces/instance'
import { spaceGitCheck } from '../spaces/gitCheck'
import { assertFolder } from '../spaces/service'
import { paths } from '../platform/paths'
import { getProfileStore } from '../profiles/instance'
import { listFolders } from '../remote/listFolders'
import { openSessions } from '../remote/openList'
import { pickByValue } from '../remote/pickByValue'
import { assistantService } from '../assistant/instance'
import type { OpenAssistantRequest } from '../../shared/contracts'
import { registerGroup } from './registry'

function assertDirectory(path: string): void {
  let isDirectory = false
  try {
    isDirectory = statSync(path).isDirectory()
  } catch {
    // reported below
  }
  if (!isDirectory) throw new Error(`The project folder does not exist: ${path}`)
}

/** Slice 152c (C6): `accountId` and `firstMessage` are strings when present, `firstMessage` 1 to 20,000 characters; anything else is `Invalid request.` */
export function parseOpenAssistantRequest(value: unknown): OpenAssistantRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid request.')
  const v = value as Record<string, unknown>
  const request: OpenAssistantRequest = {}
  if (v['accountId'] !== undefined) {
    if (typeof v['accountId'] !== 'string' || v['accountId'].length === 0 || v['accountId'].length > 200) throw new Error('Invalid request.')
    request.accountId = v['accountId']
  }
  if (v['firstMessage'] !== undefined) {
    if (typeof v['firstMessage'] !== 'string' || v['firstMessage'].length < 1 || v['firstMessage'].length > 20_000) throw new Error('Invalid request.')
    request.firstMessage = v['firstMessage']
  }
  return request
}

export function registerSessions(): void {
  registerGroup('sessions', {
    list: async () => sessionManager().list(),
    // Slice 127a (decisions 1491, 1498): a host's open Claunes sessions for the Remote section of another Mac.
    listOpen: async () => openSessions(sessionManager().list()),
    start: async (request) => {
      const parsed = parseNewSessionRequest(request, isGrantedPath)
      assertDirectory(parsed.projectPath)
      const started = await sessionManager().start(parsed)
      // Slice 08 feeds recentProjects; decision 77 also remembers the profile that started the session in this space.
      spacesService().recordStart({ projectPath: parsed.projectPath, profileId: started.profileId })
      return started
    },
    // Slice 45: a chat has no folder to check and no space to remember, so `recordStart` is not called (the chat folder never shows as recent).
    startChat: async (request) => sessionManager().startChat(parseNewChatRequest(request, isGrantedPath)),
    chatFolder: async () => chatFolder(),
    chatModels: async (accountId) => sessionManager().chatModels(parseId(accountId, 'account id')),
    send: async (id, text, attachments) => sessionManager().send(parseId(id), parseText(text), parseAttachments(attachments, isGrantedPath)),
    answer: async (id, requestId, answer) => sessionManager().answer(parseId(id), parseId(requestId, 'request id'), parseAnswer(answer)),
    stop: async (id) => sessionManager().stop(parseId(id)),
    markDone: async (id) => sessionManager().markDone(parseId(id)),
    markRead: async (id) => sessionManager().markRead(parseId(id)),
    rename: async (id, title) => {
      const clean = parseText(title, 'title').replace(/\s+/g, ' ').trim()
      if (clean.length === 0 || clean.length > 200) throw new Error('Invalid title')
      return sessionManager().rename(parseId(id), clean)
    },
    setModel: async (id, model) => sessionManager().setModel(parseId(id), model === null ? null : parseId(model, 'model')),
    setPermissionMode: async (id, mode) => sessionManager().setPermissionMode(parseId(id), parseMode(mode)),
    // Slice 68: the effort and the mode of a Codex session; the next turn carries them.
    setEffort: async (id, effort) => sessionManager().setEffort(parseId(id), parseEffort(effort)),
    setCodexMode: async (id, mode) => sessionManager().setCodexMode(parseId(id), parseCodexMode(mode)),
    setCopilotMode: async (id, mode) => sessionManager().setCopilotMode(parseId(id), parseCopilotMode(mode)),
    models: async (profileId) => sessionManager().modelsFor(profileId === null || profileId === undefined ? null : parseId(profileId, 'profile id')),
    commands: async (id, opening) => sessionManager().commands(parseId(id), opening === true),
    events: async (id) => sessionManager().loadEvents(parseId(id)),
    // Slice 08
    setViewed: async (id) => setViewedSession(id === null ? null : parseId(id)),
    setVisible: async (ids) => setVisibleSessions(parseIdList(ids)),
    confirmQuit: async () => getQuitGuard().confirm(),
    cancelQuit: async () => getQuitGuard().cancel(),
    recentProjects: async () =>
      projectsRepo
        .recent(20)
        .map((row) => row.path)
        .filter((path) => {
          try {
            return statSync(path).isDirectory()
          } catch {
            return false
          }
        })
        .slice(0, 10),
    // Decisions 77, 78
    spaces: async () => spacesService().list(),
    hideSpace: async (path) => spacesService().hide(path as string),
    unhideSpace: async (path) => spacesService().unhide(path as string),
    // Slice 90 (decisions 1040-1056): Remove and Trash for hidden spaces
    spaceDeleteStates: async () => deleteSpace().states(),
    spaceGitCheck: async (path) => spaceGitCheck(assertFolder(path)),
    removeSpace: async (path) => deleteSpace().remove(assertFolder(path)),
    trashSpace: async (path) => deleteSpace().trash(assertFolder(path)),
    trashedAt: async (id) => sessionsRepo.get(parseId(id))?.trashedAt ?? null,
    // Decision 88
    setSpaceDefaultProfile: async (path, profileId) =>
      spacesService().setDefaultProfile(path as string, profileId === null ? null : parseId(profileId, 'profile id')),
    // Slice 102
    setSpaceFavorite: async (path, favorite) => spacesService().setFavorite(path as string, favorite as boolean),
    // Decision 90
    handoverPreview: async (id) => sessionManager().handoverPreview(parseId(id)),
    continueOnAccount: async (id, profileId) => {
      const continued = await sessionManager().continueOnAccount(parseId(id), parseId(profileId, 'profile id'))
      spacesService().recordStart({ projectPath: continued.projectPath, profileId: continued.profileId })
      return continued
    },
    // Slice 45c: a chat has no folder to remember and no profile, so `recordStart` is not called.
    continueChatOnAccount: async (id, accountId) => sessionManager().continueChatOnAccount(parseId(id), parseId(accountId, 'account id')),
    // Slice 152c (C6): the Claunes Assistant: its account and its one open chat.
    assistantStatus: async () => assistantService().status(),
    setAssistantAccount: async (accountId) => assistantService().setAccount(parseId(accountId, 'account id')),
    openAssistant: async (request) => assistantService().open(parseOpenAssistantRequest(request)),
    // Slice 75 (decisions 790-798): a Codex picture; the manager checks the file (`pictureFile`), this layer only holds the Electron calls.
    picture: async (id, itemId) => sessionManager().picture(parseId(id), parseId(itemId, 'item id')),
    revealPicture: async (id, itemId) => shell.showItemInFolder((await sessionManager().pictureFile(parseId(id), parseId(itemId, 'item id'))).path),
    savePicture: async (id, itemId) => {
      const { path, home, ext, root, prefix } = await sessionManager().pictureFile(parseId(id), parseId(itemId, 'item id'))
      return savePictureCopy(path, ext, {
        env: process.env,
        codexHome: home,
        ...(root ? { picture: { root } } : {}), // slice 85a (B3.3): a Copilot picture is checked inside its own folder
        ...(prefix ? { prefix } : {}),
        showSaveDialog: (options) => {
          const window = BrowserWindow.getFocusedWindow()
          return window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options)
        }
      })
    },
    attachPicture: async (id, itemId) => sessionManager().attachPicture(parseId(id), parseId(itemId, 'item id')),
    // Decision 79
    pickFiles: async () => pickFiles({ env: process.env, showOpenDialog: (options) => dialog.showOpenDialog(options) }),
    // Slice 122e (B5.1): the folders of this machine's disk; through the forwarder it is the host's disk. The locked places of decision 136 stay locked.
    listFolders: async (path) =>
      listFolders(path === null || path === undefined ? null : typeof path === 'string' ? path : '', {
        home: homedir(),
        idOf: (path) => {
          try {
            const st = nodeFs.statSync(path, { bigint: true })
            return `${st.dev}:${st.ino}`
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code
            if (code === 'ENOENT' || code === 'ENOTDIR') return null
            throw error
          }
        },
        refusedRoots: () => refusedRoots({ accounts: () => getProfileStore().listAccounts(), home: homedir(), claunesHome: paths.home(), fs: nodeFs })
      }),
    // Slice 122e (B5.2): local to this Mac; the bytes go with the call, nothing is granted.
    pickFilesByValue: async () => pickByValue({ showOpenDialog: (options) => dialog.showOpenDialog(options) }),
    pickFolder: async () => {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
      return result.canceled ? null : (result.filePaths[0] ?? null)
    }
  })
}
