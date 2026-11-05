import { BrowserWindow, dialog } from 'electron'
import { applyCleanupForProfile, cleanupOffers, dismissCleanupForProfile } from '../archive/cleanupOffer'
import { exportMarkdown, saveExport } from '../archive/export'
import { getArchiveIndex } from '../archive/index/instance'
import { search } from '../archive/index/search'
import { parseSearchQuery } from '../archive/index/validate'
import { replayEvents } from '../archive/replay'
import { getDb } from '../db'
import { getProfileStore } from '../profiles/instance'
import { registerGroup } from './registry'

function parseId(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) throw new Error(`Invalid ${what}`)
  return value
}

export function registerArchive(): void {
  registerGroup('archive', {
    search: async (query) => search(getDb(), parseSearchQuery(query)),
    replay: async (sessionId) => replayEvents(getDb(), parseId(sessionId, 'session id')),
    // The text is not redacted: it is the user's own explicit copy (the confirmation says it can hold secrets).
    exportMarkdown: async (sessionId) => exportMarkdown(getDb(), parseId(sessionId, 'session id'), getProfileStore()),
    saveExport: async (sessionId) =>
      saveExport(getDb(), parseId(sessionId, 'session id'), getProfileStore(), {
        pickPath: async (defaultName, message) => {
          const options = { defaultPath: defaultName, message, filters: [{ name: 'Markdown', extensions: ['md'] }], properties: ['createDirectory' as const] }
          const window = BrowserWindow.getFocusedWindow()
          const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
          return result.canceled ? undefined : result.filePath
        }
      }),
    status: async () => {
      const index = getArchiveIndex()
      if (index) return index.status()
      const row = getDb().db.prepare('SELECT COUNT(DISTINCT source_path) AS n FROM archive_files').get() as { n: number }
      return { importedFiles: row.n, pendingFiles: 0, archiveBytes: 0, indexBytes: 0 }
    },
    // Decision 31. Listing is read-only; only applyCleanup writes, and only the renderer's Apply button calls it.
    cleanupOffers: async () => cleanupOffers(getProfileStore().list()),
    applyCleanup: async (profileId) => {
      applyCleanupForProfile(getProfileStore(), parseId(profileId, 'profile id'))
    },
    dismissCleanup: async (profileId) => {
      dismissCleanupForProfile(getProfileStore(), parseId(profileId, 'profile id'))
    }
  })
}
