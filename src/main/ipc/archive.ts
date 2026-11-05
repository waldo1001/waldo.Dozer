import { getArchiveIndex } from '../archive/index/instance'
import { search } from '../archive/index/search'
import { parseSearchQuery } from '../archive/index/validate'
import { getDb } from '../db'
import { registerGroup } from './registry'

export function registerArchive(): void {
  registerGroup('archive', {
    search: async (query) => search(getDb(), parseSearchQuery(query)),
    // Slice 11 replaces these two.
    replay: async () => {
      throw new Error('Replay arrives with slice 11')
    },
    exportMarkdown: async () => {
      throw new Error('Export arrives with slice 11')
    },
    status: async () => {
      const index = getArchiveIndex()
      if (index) return index.status()
      const row = getDb().db.prepare('SELECT COUNT(DISTINCT source_path) AS n FROM archive_files').get() as { n: number }
      return { importedFiles: row.n, pendingFiles: 0, archiveBytes: 0, indexBytes: 0 }
    }
  })
}
