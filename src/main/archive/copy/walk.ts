import { promises as fs } from 'node:fs'
import { join } from 'node:path'

export interface WalkedFile {
  path: string
  size: number
  mtimeMs: number
}

/**
 * Every regular file below `dir`, oldest first (the files closest to Claude Code's own cleanup are archived
 * first). Symlinks are skipped, never followed. A missing dir yields nothing.
 */
export async function walkFiles(dir: string): Promise<WalkedFile[]> {
  const out: WalkedFile[] = []
  async function visit(current: string): Promise<void> {
    let entries
    try {
      entries = await fs.readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) await visit(full)
      else if (entry.isFile()) {
        try {
          const st = await fs.stat(full)
          out.push({ path: full, size: st.size, mtimeMs: st.mtimeMs })
        } catch {
          // vanished between readdir and stat
        }
      }
    }
  }
  await visit(dir)
  return out.sort((a, b) => a.mtimeMs - b.mtimeMs || (a.path < b.path ? -1 : 1))
}
