import { BrowserWindow } from 'electron'
import { appSettings } from '../appSettings/instance'
import { emitEvent } from '../ipc/registry'
import { getProfileStore } from '../profiles/instance'
import { UsageMeter } from './meter'
import { createUsageSamples, type UsageSamples } from './samples'

let meter: UsageMeter | undefined
let samples: UsageSamples | undefined

/** Slice 169a (A2.3): the one sample ring of the app (memory only). */
export function getUsageSamples(): UsageSamples {
  samples ??= createUsageSamples()
  return samples
}

/** Decision 104: the one usage meter of the app. Off when the app-wide setting says so. */
export function getUsageMeter(): UsageMeter {
  meter ??= new UsageMeter({
    enabled: appSettings().usageMeter,
    emit: (payload) => emitEvent(() => BrowserWindow.getAllWindows(), 'usage:changed', payload),
    onFigures: (accountId, windows, at) => getUsageSamples().add(accountId, windows, at),
    emitStatus: (payload) => emitEvent(() => BrowserWindow.getAllWindows(), 'usage:status', payload),
    // Slice 49, P5: only a logged-in account is fetched for.
    isLoggedIn: (accountId) => getProfileStore().getAccount(accountId)?.lastAuthState === 'logged_in'
  })
  return meter
}
