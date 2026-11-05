import { ProfileStore } from './store'

let instance: ProfileStore | undefined

/** The one store of the running app. Tests construct their own ProfileStore instead. */
export function getProfileStore(): ProfileStore {
  instance ??= new ProfileStore()
  return instance
}
