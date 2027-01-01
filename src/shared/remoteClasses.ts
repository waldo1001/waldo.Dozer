/**
 * Slice 122, B4: where a call or an event runs while the window shows a remote host. Every method of `DozerApi` and every key of
 * `DozerEvents` is listed here on purpose: `tests/remoteClassesComplete.test.ts` reads `contracts.ts` and fails for a name that is
 * in no list, so a later slice must put its method in `FORWARDED`, or in one of the other lists. `<group>:*` stands for a whole group.
 */
export type RemoteClass = 'forwarded' | 'local' | 'off' | 'variant'
export type RemoteEventClass = 'forwarded' | 'local' | 'off'

const LOCAL: readonly string[] = ['remote:*', 'settings:*', 'updates:*', 'help:*', 'app:*', 'sessions:confirmQuit', 'sessions:cancelQuit', 'sessions:setViewed', 'sessions:setVisible', 'sessions:pickFilesByValue', 'sessions:assistantStatus', 'sessions:setAssistantAccount', 'sessions:openAssistant']

const OFF: readonly string[] = [
  'files:open', 'files:reveal', 'files:openInVsCode', 'files:revealSpace', 'files:openSpaceInVsCode', 'files:write', 'git:openFile',
  'sessions:revealPicture', 'sessions:attachPicture', 'sessions:pickFolder', 'sessions:pickFiles',
  'browser:*',
  'operators:inboxAddFile', // slice 215: a file picked on this Mac does not cross; text into the inbox does
  'accounts:login', 'accounts:loginWithCode', 'accounts:submitLoginCode', 'accounts:cancelLogin', 'accounts:logout',
  'panel:copyLoginCommands', 'extensions:copyLoginCommands' // slice 154: writes the clipboard of the machine the app runs on, for a terminal on that machine
]

const VARIANT: readonly string[] = ['sessions:savePicture', 'archive:saveExport', 'git:openDiffWindow']

const FORWARDED: readonly string[] = [
  'diagnostics:get',
  'profiles:list', 'profiles:create', 'profiles:update', 'profiles:delete',
  'accounts:list', 'accounts:create', 'accounts:update', 'accounts:setNestWithoutAsking', 'accounts:setAllowedFrom', 'accounts:removeAlwaysAllowedTool', 'accounts:delete', 'accounts:status', 'accounts:acknowledgeAccountChange', 'accounts:mcpServers', 'accounts:localModels', 'accounts:createLocal', 'accounts:updateLocal', 'accounts:localCompact',
  'extensions:mcpServers', 'extensions:addMcpServer', 'extensions:removeMcpServer', 'extensions:plugins', 'extensions:marketplaces', 'extensions:addMarketplace', 'extensions:availablePlugins', 'extensions:installPlugin', 'extensions:uninstallPlugin', 'extensions:pluginOptions', 'extensions:configurePlugin',
  'sessions:list', 'sessions:listOpen', 'sessions:start', 'sessions:startChat', 'sessions:chatFolder', 'sessions:chatModels', 'sessions:send', 'sessions:answer', 'sessions:stop', 'sessions:markDone', 'sessions:markRead', 'sessions:rename', 'sessions:setModel', 'sessions:setPermissionMode', 'sessions:setEffort', 'sessions:setCodexMode', 'sessions:picture', 'sessions:setCopilotMode', 'sessions:models', 'sessions:commands', 'sessions:events', 'sessions:recentProjects', 'sessions:spaces', 'sessions:hideSpace', 'sessions:unhideSpace', 'sessions:spaceDeleteStates', 'sessions:spaceGitCheck', 'sessions:removeSpace', 'sessions:trashSpace', 'sessions:trashedAt', 'sessions:setSpaceDefaultProfile', 'sessions:setSpaceFavorite', 'sessions:listFolders', 'sessions:handoverPreview', 'sessions:continueOnAccount', 'sessions:continueChatOnAccount',
  'archive:search', 'archive:replay', 'archive:exportMarkdown', 'archive:status', 'archive:cleanupOffers', 'archive:applyCleanup', 'archive:dismissCleanup',
  'usage:get', 'usage:status', 'usage:samples', 'usage:fetch',
  'terminal:attach', 'terminal:run', 'terminal:signIn', 'terminal:input', 'terminal:resize', 'terminal:restart',
  'files:list', 'files:read', 'files:watch',
  'git:changes', 'git:diff',
  'panel:environment', 'panel:context', 'panel:connectors', 'panel:reconnect', 'panel:tasks', 'panel:stopTask',
  'schedules:list', 'schedules:get', 'schedules:update', 'schedules:setPaused', 'schedules:runNow', 'schedules:remove', 'schedules:markSeen', 'schedules:reopenRun',
  'brain:snapshot', 'brain:history',
  // Slice 215 (B1.1): the operators of a host are the window's while it shows that host (decision 2355 is replaced); `inboxAddFile` is off.
  'operators:list', 'operators:create', 'operators:update', 'operators:remove', 'operators:restore', 'operators:startConversation', 'operators:memory', 'operators:noteRead', 'operators:noteSave', 'operators:noteRemove', 'operators:noteRestore', 'operators:inboxAddText', 'operators:inboxRead', 'operators:addSpace', 'operators:removeSpace', 'operators:setAlwaysAllow'
]

export const CHANNEL_LISTS = { local: LOCAL, off: OFF, variant: VARIANT, forwarded: FORWARDED } as const

const EVENT_LOCAL: readonly string[] = ['settings:changed', 'updates:status', 'app:quit-requested', 'app:select-session', 'overview:waiting-count', 'remote:serving', 'remote:status', 'remote:open', 'remote:open-session', 'remote:inline', 'remote:inline-summary', 'remote:operators', 'remote:link-computers']
const EVENT_OFF: readonly string[] = ['browser:state', 'browser:activity']
const EVENT_FORWARDED: readonly string[] = [
  'session:event', 'session:summary', 'account:auth', 'account:auth-output', 'archive:progress', 'usage:changed', 'usage:status',
  'terminal:data', 'terminal:exit', 'terminal:runOutput', 'files:changed', 'session:tasks', 'sessions:commands-changed',
  'schedules:changed', 'brain:spark', 'brain:changed', 'brain:state',
  'operators:changed', 'operators:memory-changed' // slice 215 (B1.2)
]

export const EVENT_LISTS = { local: EVENT_LOCAL, off: EVENT_OFF, forwarded: EVENT_FORWARDED } as const

function listed(list: readonly string[], channel: string): boolean {
  if (list.includes(channel)) return true
  const [group = '', method, ...rest] = channel.split(':')
  return method !== undefined && rest.length === 0 && list.includes(`${group}:*`)
}

/** Throws `No remote class for <channel>` for a name no list holds (not a method of `DozerApi`). */
export function classOf(channel: string): RemoteClass {
  if (listed(LOCAL, channel)) return 'local'
  if (listed(OFF, channel)) return 'off'
  if (listed(VARIANT, channel)) return 'variant'
  if (listed(FORWARDED, channel)) return 'forwarded'
  throw new Error(`No remote class for ${channel}`)
}

/** Every `remote:*` event is this Mac's own; an event nobody listed is the host's (it travels). */
export function eventClassOf(event: string): RemoteEventClass {
  if (EVENT_LOCAL.includes(event) || event.startsWith('remote:')) return 'local'
  if (EVENT_OFF.includes(event)) return 'off'
  return 'forwarded'
}
