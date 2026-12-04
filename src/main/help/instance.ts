import { app } from 'electron'
import { join } from 'node:path'
import type { HelpStatus } from '../../shared/contracts'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { loadGuide, type Guide } from './guide'
import { helpPaths } from './paths'
import { helpServer, type HelpPort } from './server'
import { dismissBanner, helpStatus, recordRun } from './versions'

/** Slice 152b (B3, B7, B9): the one guide of the app run, read on first use, and the file of the last version. */

let guide: Guide | undefined

export const versionsFile = (): string => join(paths.home(), 'versions.json')

/** Loaded once per app run, on first use. */
export function helpGuide(): Guide {
  guide ??= loadGuide(helpPaths({ env: process.env, isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, mainDir: __dirname }))
  return guide
}

/** For tests. */
export function setHelpGuide(value: Guide | undefined): void {
  guide = value
}

/** Called once at app start, after the home guard. A write error is logged and never stops the start. */
export function recordHelpRun(): void {
  try {
    recordRun(versionsFile(), app.getVersion())
  } catch (error) {
    log('warn', 'help', 'recording the run failed', { error: String(error) })
  }
}

export function currentHelpStatus(): HelpStatus {
  return helpStatus(versionsFile(), process.env)
}

export function dismissHelpBanner(): void {
  dismissBanner(versionsFile())
}

/** What the session manager is given: one server per launch; none when the guide has neither pages nor a changelog. */
export function helpPort(): HelpPort {
  return {
    serverFor: (opts) => {
      const g = helpGuide()
      if (g.pages.length === 0 && g.changelog === null) return undefined
      const status = currentHelpStatus()
      // An unreadable versions.json gives no current version: this run's own is the next best.
      return helpServer(g, { current: status.current || app.getVersion(), previous: status.previous }, opts)
    }
  }
}
