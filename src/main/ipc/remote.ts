import { addRemoteHost, attachRemoteHost, detachRemoteHost, remoteHosts, remoteStatus, removeRemoteHost } from '../remote/clientInstance'
import { remoteServing } from '../remote/hostInstance'
import { remoteOpen, retryRemoteWatch, setRemoteInline, syncRemoteWatch } from '../remote/watchInstance'
import { registerGroup } from './registry'

/** Slice 122: the `remote` group. 122c has `serving`; 122d adds the client's methods. Every one is class `local` (`remote:*`). */
export function registerRemote(): void {
  registerGroup('remote', {
    serving: async () => remoteServing(),
    status: async () => remoteStatus(),
    hosts: async () => remoteHosts(),
    addHost: async (name, target) => {
      if (typeof name !== 'string' || typeof target !== 'string') throw new Error('Enter a name.')
      const hosts = addRemoteHost(name, target)
      syncRemoteWatch() // slice 127b: the new host gets its background connection
      return hosts
    },
    removeHost: async (id) => {
      if (typeof id !== 'string') throw new Error('Unknown host.')
      const hosts = await removeRemoteHost(id)
      syncRemoteWatch() // slice 127b: its background connection ends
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
    setInline: async (target) => setRemoteInline(target)
  })
}
