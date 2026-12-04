import { useEffect, useMemo, useState } from 'react'
import type { HelpStatus } from '../../../shared/contracts'
import { useOverview } from '../overview/OverviewProvider'
import { useRemote } from '../remote/useRemote'
import { bannerActions, bannerApi, WhatsNewBannerView } from './WhatsNewBannerView'

/** Slice 152e (E9): asks `help.status()` once at mount and shows the banner after an update. */
export function WhatsNewBanner(): React.JSX.Element | null {
  const { openAssistant } = useOverview()
  const { status: remote } = useRemote()
  const [status, setStatus] = useState<HelpStatus | null>(null)
  useEffect(() => {
    let current = true
    bannerApi
      .status()
      .then((next) => {
        if (current) setStatus(next)
      })
      .catch((e: unknown) => console.error('help.status failed', e))
    return () => {
      current = false
    }
  }, [])
  const actions = useMemo(
    () => bannerActions({ previous: status?.previous ?? null, openAssistant, dismissBanner: bannerApi.dismissBanner, hide: () => setStatus(null), log: (e) => console.error('what is new banner', e) }),
    [status?.previous, openAssistant]
  )
  return <WhatsNewBannerView status={status} showsHost={remote.showsHost} onSee={() => void actions.see()} onDismiss={() => void actions.dismiss()} />
}
