import { remoteServing } from '../remote/hostInstance'
import { registerGroup } from './registry'

/** Slice 122: the `remote` group. 122c has `serving`; 122d adds the client's methods. */
export function registerRemote(): void {
  registerGroup('remote', {
    serving: async () => remoteServing()
  })
}
