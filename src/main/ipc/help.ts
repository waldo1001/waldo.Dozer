import type { ClaunesApi, HelpStatus } from '../../shared/contracts'
import { currentHelpStatus, dismissHelpBanner } from '../help/instance'
import { registerGroup } from './registry'

/** Slice 152b (B8): the banner's two calls. Local: a window showing another Mac still has this Mac's version. */
export function helpHandlers(deps: { status: () => HelpStatus; dismiss: () => void } = { status: currentHelpStatus, dismiss: dismissHelpBanner }): ClaunesApi['help'] {
  return {
    status: async () => deps.status(),
    dismissBanner: async () => {
      deps.dismiss()
    }
  }
}

export function registerHelp(): void {
  registerGroup('help', helpHandlers())
}
