import { BrowserWindow, dialog } from 'electron'
import { applyCleanup, cleanupOffers, dismissCleanup } from '../archive/cleanupOffer'
import { exportMarkdown, saveExport } from '../archive/export'
import { getArchiveIndex } from '../archive/index/instance'
import { search } from '../archive/index/search'
import { parseSearchQuery } from '../archive/index/validate'
import { archiveReplay } from '../archive/replay'
import { getDb } from '../db'
import { getProfileStore } from '../profiles/instance'
import { sessionManager } from '../sessions/singleton'
import { registerGroup } from './registry'

function parseId(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) throw new Error(`Invalid ${what}`)
  return value
}

export function registerArchive(): void {
  registerGroup('archive', {
    search: async (query) => search(getDb(), parseSearchQuery(query)),
    // Slice 77b: a Codex session is replayed from its thread (`thread/read`), else from its archive copy; every other session from its Claude transcript.
    replay: async (sessionId) => archiveReplay(getDb(), parseId(sessionId, 'session id'), (summary) => sessionManager().codexArchiveReplay(summary)),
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
    // Decision 31 no longer applies (decisions 62 and 63): nothing is offered and nothing is written to a config dir.
    cleanupOffers: async () => cleanupOffers(),
    applyCleanup: async (profileId) => applyCleanup(parseId(profileId, 'profile id')),
    dismissCleanup: async (profileId) => dismissCleanup(parseId(profileId, 'profile id'))
  })
}
