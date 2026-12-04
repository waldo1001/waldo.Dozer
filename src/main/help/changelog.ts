import { WHATS_NEW_MAX } from '../../shared/help'
import { isNewer } from '../updates/version'
import type { GuidePage } from './guide'
import type { HelpResult } from './server'

/** Slice 152b (B5): the version sections of the changelog and the text of `whats_new`. */

const VERSION_HEADING = /^(\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)$/
const VERSION = /^\d+\.\d+\.\d+$/

/** The `## X.Y.Z (date)` sections in file order (newest first); `Unreleased`, `Earlier versions` and the introduction are never among them. */
export function versionSections(changelog: GuidePage): Array<{ version: string; date: string; text: string }> {
  const out: Array<{ version: string; date: string; text: string }> = []
  for (const section of changelog.sections) {
    const match = VERSION_HEADING.exec(section.heading)
    if (match) out.push({ version: match[1]!, date: match[2]!, text: section.text })
  }
  return out
}

const block = (s: { version: string; date: string; text: string }): string => `## ${s.version} (${s.date})\n${s.text}`

export function whatsNewText(changelog: GuidePage, versions: { current: string; previous: string | null }, sinceVersion: unknown): HelpResult {
  if (sinceVersion !== undefined && (typeof sinceVersion !== 'string' || !VERSION.test(sinceVersion))) return { text: 'Give sinceVersion as X.Y.Z.', isError: true }
  const since = sinceVersion ?? versions.previous
  const all = versionSections(changelog)
  if (since === null) {
    const newest = all[0]
    if (!newest) return { text: 'The list of what is new is not part of this build.', isError: true }
    return { text: `What is new in Claunes ${versions.current}:\n\n${block(newest)}`, isError: false }
  }
  const newer = all.filter((s) => isNewer(s.version, since))
  if (newer.length === 0) return { text: `Nothing is new since ${since}. This is Claunes ${versions.current}.`, isError: false }
  const shown = newer.slice(0, WHATS_NEW_MAX)
  const parts = [`What is new since ${since}:`, ...shown.map(block)]
  if (newer.length > shown.length) parts.push(`[${newer.length - shown.length} versions before ${shown[shown.length - 1]!.version} are left out.]`)
  return { text: parts.join('\n\n'), isError: false }
}
