import type { UpdateStatus } from '../../../shared/contracts'

/** `14:32`: 24 h, local time (or the given zone, for tests). en-GB so midnight reads 00:05, never 24:05. */
function clock(at: string, timeZone?: string): string {
  return new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone })
}

/** Slice 130 B6: why this Windows copy does not update itself. */
function windowsUnsupportedLine(status: Extract<UpdateStatus, { kind: 'unsupported' }>): string {
  const detail = status.detail ?? ''
  const reasons: Record<NonNullable<typeof status.reason>, string> = {
    build: 'it is a build from builds\\',
    test: 'it is a test copy',
    unpackaged: 'it is not a packaged app',
    location: 'it lies in a drive root or on a network folder',
    foreign: `its folder holds other files too (${detail})`,
    arch: `there is no Windows release for ${detail}`
  }
  return status.reason === undefined ? 'This copy does not update itself.' : `This copy does not update itself: ${reasons[status.reason]}.`
}

/**
 * Slice 50 B17: the state line of the Settings card. `checking` has no line of its own: the card keeps the previous one
 * (`keepLine`). `null` is "nothing to say".
 */
export function updateLineText(status: UpdateStatus, timeZone: string | undefined, windows: boolean): string | null {
  switch (status.kind) {
    case 'idle':
      return status.checkedAt === null ? null : `Up to date · checked ${clock(status.checkedAt, timeZone)}`
    case 'checking':
      return null
    case 'downloading':
      return `Downloading ${status.version}…`
    case 'ready':
      return `${status.version} is ready. It installs when you restart or quit.`
    case 'unverified':
      return `${status.version} could not be verified: ${status.check}`
    case 'install-failed':
      return `The update to ${status.version} failed. Your current version still works; Check now tries again.`
    case 'failed':
      return `Could not check: ${status.reason}`
    case 'no-gh':
      return windows ? 'gh is not installed. Install it with winget install GitHub.cli, then run gh auth login.' : 'gh is not installed. Install it with Homebrew, then run gh auth login.'
    case 'off':
      return 'Automatic checks are off.'
    case 'unsupported':
      return windows ? windowsUnsupportedLine(status) : 'Updates only for the copy in /Applications.'
  }
}

/** While `checking`, the line shown before it stays; every other kind shows its own. */
export function keepLine(status: UpdateStatus, previous: string | null, timeZone: string | undefined, windows: boolean): string | null {
  return status.kind === 'checking' ? previous : updateLineText(status, timeZone, windows)
}

/** Slice 50 B16: the sidebar footer line. `restart` calls `updates.restart()`, `settings` opens Settings. */
export function sidebarLine(status: UpdateStatus): { text: string; action: 'restart' | 'settings' } | null {
  if (status.kind === 'ready') return { text: `Update ${status.version} ready`, action: 'restart' }
  if (status.kind === 'unverified') return { text: `Update ${status.version} could not be verified`, action: 'settings' }
  if (status.kind === 'install-failed') return { text: `Update ${status.version} failed`, action: 'settings' }
  return null
}

/** The message of a rejected IPC call, without Electron's `Error invoking remote method '...': Error: ` prefix. */
export function ipcMessage(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
}
