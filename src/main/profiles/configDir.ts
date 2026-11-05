import { mkdirSync } from 'node:fs'
import type { Profile } from '../../shared/contracts'
import { log } from '../platform/log'
import { applyLinks, inspectPath, planLinks, readLinkTarget, type LinkResult } from './links'
import type { ProfileStore } from './store'

/**
 * Makes a profile's config dir exist and brings its symlinks in line with shareFromId/sharedItems.
 * The default profile (~/.claude, decision 10) is never touched: it is the source, not a target.
 */
export function prepareConfigDir(profile: Profile, store: ProfileStore): LinkResult[] {
  if (profile.isDefault) return []
  mkdirSync(profile.configDir, { recursive: true })
  const source = profile.shareFromId ? store.get(profile.shareFromId) : undefined
  const actions = planLinks(profile.configDir, source?.configDir ?? null, profile.sharedItems, inspectPath, readLinkTarget)
  const results = applyLinks(actions)
  for (const r of results) {
    if (r.outcome === 'conflict' || r.outcome === 'skipped') {
      log('warn', 'profiles', `link ${r.action.item}: ${r.outcome}`, { profileId: profile.id, reason: r.reason })
    }
  }
  return results
}

/** App start: self-heal every live profile. One broken profile never blocks the others. */
export function prepareAllConfigDirs(store: ProfileStore): void {
  for (const profile of store.list()) {
    try {
      prepareConfigDir(profile, store)
    } catch (error) {
      log('error', 'profiles', 'prepareConfigDir failed', { profileId: profile.id, error: error instanceof Error ? error.message : String(error) })
    }
  }
}
