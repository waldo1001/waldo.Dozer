import { addRemoteHost, attachRemoteHost, detachRemoteHost, remoteHosts, remoteStatus, removeRemoteHost } from '../remote/clientInstance'
import { remoteServing } from '../remote/hostInstance'
import { registerGroup } from './registry'

/** Slice 122: the `remote` group. 122c has `serving`; 122d adds the client's methods. Every one is class `local` (`remote:*`). */
export function registerRemote(): void {
  registerGroup('remote', {
    serving: async () => remoteServing(),
    status: async () => remoteStatus(),
    hosts: async () => remoteHosts(),
    addHost: async (name, target) => {
      if (typeof name !== 'string' || typeof target !== 'string') throw new Error('Enter a name.')
      return addRemoteHost(name, target)
    },
    removeHost: async (id) => {
      if (typeof id !== 'string') throw new Error('Unknown host.')
      return removeRemoteHost(id)
    },
    attach: async (id) => {
      if (typeof id !== 'string') throw new Error('Unknown host.')
      return attachRemoteHost(id)
    },
    detach: async () => detachRemoteHost()
  })
}
