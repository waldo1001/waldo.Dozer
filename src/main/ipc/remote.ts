import { addRemoteHost, attachRemoteHost, detachRemoteHost, remoteHosts, remoteStatus, removeRemoteHost } from '../remote/clientInstance'
import { remoteServing } from '../remote/hostInstance'
import { BrowserWindow } from 'electron'
import { onComputersChanged, peersChanged, remoteLinks } from '../remote/peersInstance'
import { remoteSpaceRows } from '../../shared/remoteLinks'
import { operatorStore } from '../operators/instance'
import { forgetComputer } from '../operators/service'
import type { Account, Profile, RemoteFolderList, Space } from '../../shared/contracts'
import { spaceLinksRepo } from '../db/repositories'
import { remoteDialogCall, remoteDialogEnd, remoteDialogOpen, remoteOpen, remoteOperators, remoteStartOnHost, retryRemoteWatch, setRemoteInline, syncRemoteWatch } from '../remote/watchInstance'
import { startOperatorConversationOnHost } from '../remote/operators'
import { emitEvent, registerGroup } from './registry'

/** Slice 122: the `remote` group. 122c has `serving`; 122d adds the client's methods. Every one is class `local` (`remote:*`). */
function hostIdOf(value: unknown): string {
  if (typeof value !== 'string' || value === '') throw new Error('Unknown host.')
  return value
}

export function registerRemote(): void {
  onComputersChanged((list) => emitEvent(() => BrowserWindow.getAllWindows(), 'remote:link-computers', list))
  registerGroup('remote', {
    serving: async () => remoteServing(),
    status: async () => remoteStatus(),
    hosts: async () => remoteHosts(),
    addHost: async (name, target) => {
      if (typeof name !== 'string' || typeof target !== 'string') throw new Error('Enter a name.')
      const hosts = addRemoteHost(name, target)
      syncRemoteWatch() // slice 127b: the new host gets its background connection
      peersChanged() // slice 258g: a computer more in the list
      return hosts
    },
    removeHost: async (id) => {
      if (typeof id !== 'string') throw new Error('Unknown host.')
      // Slice 258g: "Always allow" for a space there follows the computer's name, so it ends with the host. First, and here in main, so it holds with no window open.
      const name = remoteHosts().find((h) => h.id === id)?.name
      if (name !== undefined && forgetComputer(operatorStore(), name)) emitEvent(() => BrowserWindow.getAllWindows(), 'operators:changed', operatorStore().list())
      const hosts = await removeRemoteHost(id)
      syncRemoteWatch() // slice 127b: its background connection ends
      peersChanged()
      return hosts
    },
    attach: async (id) => {
      if (typeof id !== 'string') throw new Error('Unknown host.')
      return attachRemoteHost(id)
    },
    detach: async () => detachRemoteHost(),
    // Slice 127b (decisions 1493-1496): the groups of the Remote section, and a try at once on one host's background connection.
    open: async () => remoteOpen(),
    retryWatch: async (hostId) => {
      if (typeof hostId !== 'string') throw new Error('Unknown host.')
      retryRemoteWatch(hostId)
    },
    // Slice 128a (decisions 1502, 1508): the session open inline; its calls and events follow it to its Mac.
    setInline: async (target) => setRemoteInline(target),
    // Slice 135 (decisions 1571, 1575): the start dialog on another Mac. Every call goes over the dialog's full connection.
    dialogOpen: async (hostId) => remoteDialogOpen(hostIdOf(hostId)),
    dialogEnd: async () => remoteDialogEnd(),
    hostSpaces: async (hostId) => remoteDialogCall(hostIdOf(hostId), 'sessions:spaces', []) as Promise<Space[]>,
    hostProfiles: async (hostId) => {
      const id = hostIdOf(hostId)
      const [profiles, accounts] = await Promise.all([remoteDialogCall(id, 'profiles:list', []), remoteDialogCall(id, 'accounts:list', [])])
      return { profiles: profiles as Profile[], accounts: accounts as Account[] }
    },
    hostFolders: async (hostId, path) => {
      if (path !== null && typeof path !== 'string') throw new Error('Unknown folder.')
      return remoteDialogCall(hostIdOf(hostId), 'sessions:listFolders', [path]) as Promise<RemoteFolderList>
    },
    startOnHost: async (hostId, input) => {
      const i = input as { spacePath?: unknown; profileId?: unknown; projectPath?: unknown } | null
      if (typeof i !== 'object' || i === null || typeof i.spacePath !== 'string' || typeof i.projectPath !== 'string') throw new Error('Unknown folder.')
      if (typeof i.profileId !== 'string') throw new Error('Unknown profile.')
      return remoteStartOnHost(hostIdOf(hostId), { spacePath: i.spacePath, profileId: i.profileId, projectPath: i.projectPath })
    },
    spaceLinks: async () => spaceLinksRepo.list(),
    // Slice 258g (B10.7): the computers the link calls reach, and the spaces of one of them.
    linkComputers: async () => remoteLinks().computers(),
    linkSpaces: async (computer) => {
      if (typeof computer !== 'string' || computer === '') throw new Error('Unknown computer.')
      return remoteSpaceRows(await remoteLinks().call(computer, 'spaces', {}))
    },
    // Slice 215 (decisions 2460-2476): the operators of the other Macs, and a conversation started on one of them.
    operators: async () => remoteOperators(),
    startOperatorConversation: async (hostId, operatorId, request) =>
      startOperatorConversationOnHost({ showsHost: () => remoteStatus().showsHost, open: remoteDialogOpen, call: remoteDialogCall, end: remoteDialogEnd }, hostId, operatorId, request)
  })
}
