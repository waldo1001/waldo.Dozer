import { api } from '../lib/api'
import { OLD_APP_NAME } from '../../../shared/oldNames'

/** Slice 190e (P9, rule 7): what the one notice after the move says. The last part names the Dock on a Mac and the shortcut on Windows. */
export function moveNoticeText(windows: boolean): string {
  const last = windows ? 'make a new shortcut to Dozer.exe.' : 'add Dozer to your Dock.'
  return `${OLD_APP_NAME} is now Dozer. Your accounts, sessions and archive came along. Sign in again to websites in the built-in browser, and ${last}`
}

export interface MoveNoticeViewProps {
  /** The answer of `app.moveNotice()`. */
  show: boolean
  windows: boolean
  /** True while the window shows another Mac: that Mac has its own notice. */
  showsHost: boolean
  onDismiss(): void
}

/** One quiet line above the main area, like the banner after an update. Nothing without the flag, nothing while another Mac is shown. */
export function MoveNoticeView({ show, windows, showsHost, onDismiss }: MoveNoticeViewProps): React.JSX.Element | null {
  if (!show || showsHost) return null
  return (
    <div className="whats-new-banner" role="status">
      <span>{moveNoticeText(windows)}</span>
      <button className="ov-button" onClick={onDismiss}>
        Got it
      </button>
    </div>
  )
}

export interface MoveNoticeActionDeps {
  /** Takes the notice off the screen for this run. */
  hide(): void
  log(error: unknown): void
}

/** `Got it` asks main to write `noticeDismissed: true`, then hides the notice. A failing call is logged and hides it for this run only. */
export function moveNoticeActions(deps: MoveNoticeActionDeps): { dismiss(): Promise<void> } {
  return {
    dismiss: async () => {
      try {
        await api.app.dismissMoveNotice()
      } catch (e) {
        deps.log(e)
      }
      deps.hide()
    }
  }
}
