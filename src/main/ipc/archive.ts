import { BrowserWindow, dialog } from 'electron'
import { applyCleanup, cleanupOffers, dismissCleanup } from '../archive/cleanupOffer'
import { EXPORT_REPLAY_LIMITS, exportMarkdown, saveExport } from '../archive/export'
import { getArchiveIndex } from '../archive/index/instance'
import { search } from '../archive/index/search'
import { parseSearchQuery } from '../archive/index/validate'
import { archiveReplay } from '../archive/replay'
import type { ChatEvent, SessionSummary } from '../../shared/contracts'
import { getDb } from '../db'
import { getProfileStore } from '../profiles/instance'
import { sessionManager } from '../sessions/singleton'
import { registerGroup } from './registry'

function parseId(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) throw new Error(`Invalid ${what}`)
  return value
}

const codexExportRoute = (summary: SessionSummary): Promise<ChatEvent[]> => sessionManager().codexArchiveReplay(summary, EXPORT_REPLAY_LIMITS)
// Slice 80b (B5.3): the same read-only route for a Copilot session; the window keeps its limits, the export has none.
const copilotWindowRoute = (summary: SessionSummary): Promise<ChatEvent[]> => sessionManager().copilotArchiveReplay(summary)
const copilotExportRoute = (summary: SessionSummary): Promise<ChatEvent[]> => sessionManager().copilotArchiveReplay(summary, EXPORT_REPLAY_LIMITS)

export function registerArchive(): void {
  registerGroup('archive', {
    search: async (query) => search(getDb(), parseSearchQuery(query)),
    // Slice 77b: a Codex session is replayed from its thread (`thread/read`), else from its archive copy; every other session from its Claude transcript.
    replay: async (sessionId) => archiveReplay(getDb(), parseId(sessionId, 'session id'), (summary) => sessionManager().codexArchiveReplay(summary), undefined, copilotWindowRoute),
    // The text is not redacted: it is the user's own explicit copy (the confirmation says it can hold secrets).
    // Slice 79: a Codex session is exported through the same read-only route as the window, without the window's caps.
    exportMarkdown: async (sessionId) => exportMarkdown(getDb(), parseId(sessionId, 'session id'), getProfileStore(), codexExportRoute, copilotExportRoute),
    saveExport: async (sessionId) =>
      saveExport(getDb(), parseId(sessionId, 'session id'), getProfileStore(), codexExportRoute, {
        pickPath: async (defaultName, message) => {
          const options = { defaultPath: defaultName, message, filters: [{ name: 'Markdown', extensions: ['md'] }], properties: ['createDirectory' as const] }
          const window = BrowserWindow.getFocusedWindow()
          const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
          return result.canceled ? undefined : result.filePath
        }
      }, copilotExportRoute),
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
