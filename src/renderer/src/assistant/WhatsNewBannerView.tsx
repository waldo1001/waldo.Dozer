import { api } from '../lib/api'
import type { HelpStatus } from '../../../shared/contracts'
import { bannerQuestion, bannerText } from './model'

export interface WhatsNewBannerViewProps {
  /** The answer of `help.status()`; null until it came. */
  status: HelpStatus | null
  showsHost: boolean
  onSee(): void
  onDismiss(): void
}

/** Slice 152e (E9): one quiet line above the main area. Nothing while another Mac is shown, without an answer, without a banner or with no known version. */
export function WhatsNewBannerView({ status, showsHost, onSee, onDismiss }: WhatsNewBannerViewProps): React.JSX.Element | null {
  if (status === null || !status.banner || showsHost) return null
  const text = bannerText(status.current)
  if (text === null) return null
  return (
    <div className="whats-new-banner" role="status">
      <span>{text}</span>
      <button className="whats-new-link" onClick={onSee}>
        See what is new
      </button>
      <button className="ov-button" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}

export interface BannerActionDeps {
  previous: string | null
  openAssistant(firstMessage?: string): Promise<void>
  dismissBanner(): Promise<void>
  /** Takes the banner off the screen for this run. */
  hide(): void
  log(error: unknown): void
}

/** E9: `See what is new` opens the Assistant with the question, then dismisses; `Dismiss` only dismisses. A failing call hides the banner for this run and logs. */
export function bannerActions(deps: BannerActionDeps): { see(): Promise<void>; dismiss(): Promise<void> } {
  const run = async (steps: () => Promise<void>): Promise<void> => {
    try {
      await steps()
    } catch (e) {
      deps.log(e)
    }
    deps.hide()
  }
  return {
    see: () =>
      run(async () => {
        await deps.openAssistant(bannerQuestion(deps.previous))
        await deps.dismissBanner()
      }),
    dismiss: () => run(() => deps.dismissBanner())
  }
}

/** What the window calls. */
export const bannerApi = { dismissBanner: (): Promise<void> => api.help.dismissBanner(), status: (): Promise<HelpStatus> => api.help.status() }
