import { BrowserWindow } from 'electron'
import { appSettings } from '../appSettings/instance'
import { emitEvent } from '../ipc/registry'
import { getProfileStore } from '../profiles/instance'
import { UsageMeter } from './meter'

let meter: UsageMeter | undefined

/** Decision 104: the one usage meter of the app. Off when the app-wide setting says so. */
export function getUsageMeter(): UsageMeter {
  meter ??= new UsageMeter({
    enabled: appSettings().usageMeter,
    emit: (payload) => emitEvent(() => BrowserWindow.getAllWindows(), 'usage:changed', payload),
    emitStatus: (payload) => emitEvent(() => BrowserWindow.getAllWindows(), 'usage:status', payload),
    // Slice 49, P5: only a logged-in account is fetched for.
    isLoggedIn: (accountId) => getProfileStore().getAccount(accountId)?.lastAuthState === 'logged_in'
  })
  return meter
}
