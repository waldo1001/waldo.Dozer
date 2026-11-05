import { BrowserWindow } from 'electron'
import { appSettings } from '../appSettings/instance'
import { emitEvent } from '../ipc/registry'
import { UsageMeter } from './meter'

let meter: UsageMeter | undefined

/** Decision 104: the one usage meter of the app. Off when the app-wide setting says so. */
export function getUsageMeter(): UsageMeter {
  meter ??= new UsageMeter({
    enabled: appSettings().usageMeter,
    emit: (payload) => emitEvent(() => BrowserWindow.getAllWindows(), 'usage:changed', payload)
  })
  return meter
}
