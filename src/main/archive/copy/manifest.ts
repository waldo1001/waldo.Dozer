import { promises as fs } from 'node:fs'
import { dirname } from 'node:path'
import { log } from '../../platform/log'

export interface ManifestEntry {
  /** Absolute path of this copy: plain, or `<file>.gz` once compressed. */
  archivePath: string
  /** 1 for the first copy; `<name>.v<n>.<ext>` for later ones. */
  version: number
  bytesCopied: number
  sourceSize: number
  /** ISO time of the source's mtime at the last copy. */
  sourceMtime: string
  compressed: boolean
  copiedAt: string
}

export interface ManifestData {
  version: 1
  /** Add-only field: the install time for attribution (decision 30). */
  createdAt: string
  files: Record<string, ManifestEntry[]>
}

/**
 * JSON manifest at `paths.archive()/manifest.json`. The copier's only state; slice 10 mirrors it into the
 * database. Saves are atomic (temp file + rename) and serialised. A corrupt file is moved aside, never overwritten.
 */
export class Manifest {
  private data: ManifestData
  private dirty = false
  private saving: Promise<void> = Promise.resolve()
  private timer: NodeJS.Timeout | undefined
  private onDisk: boolean

  private constructor(
    readonly file: string,
    data: ManifestData,
    readonly isNew: boolean
  ) {
    this.data = data
    this.onDisk = !isNew
  }

  static async load(file: string, now: () => Date = () => new Date()): Promise<Manifest> {
    let text: string | undefined
    try {
      text = await fs.readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (text !== undefined) {
      try {
        const parsed = JSON.parse(text) as Partial<ManifestData>
        if (parsed.version === 1 && parsed.files && typeof parsed.files === 'object' && typeof parsed.createdAt === 'string') {
          return new Manifest(file, parsed as ManifestData, false)
        }
        throw new Error('unexpected manifest shape')
      } catch (error) {
        const aside = file.replace(/\.json$/, '') + `.corrupt-${now().toISOString().replace(/[:.]/g, '-')}.json`
        await fs.rename(file, aside)
        log('error', 'archive', 'manifest unreadable, moved aside', { aside, error: String(error) })
      }
    }
    return new Manifest(file, { version: 1, createdAt: now().toISOString(), files: {} }, true)
  }

  get createdAt(): string {
    return this.data.createdAt
  }

  sources(): string[] {
    return Object.keys(this.data.files)
  }

  entries(sourcePath: string): ManifestEntry[] {
    return this.data.files[sourcePath] ?? []
  }

  /** The newest version, the one future appends go to. */
  last(sourcePath: string): ManifestEntry | undefined {
    const list = this.data.files[sourcePath]
    return list && list.length > 0 ? list[list.length - 1] : undefined
  }

  add(sourcePath: string, entry: ManifestEntry): void {
    const list = this.data.files[sourcePath] ?? (this.data.files[sourcePath] = [])
    list.push(entry)
    this.touch()
  }

  /** Call after mutating an entry in place. */
  touch(): void {
    this.dirty = true
  }

  /** Coalesced save: at most one write per `delayMs`. */
  scheduleSave(delayMs = 1000): void {
    this.touch()
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.save().catch((error) => log('warn', 'archive', 'manifest save failed', { error: String(error) }))
    }, delayMs)
    this.timer.unref?.()
  }

  /** Atomic write, only when something changed. `force` writes a new manifest anyway (records the install time). */
  save(force = false): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.saving = this.saving.then(
      () => this.write(force),
      () => this.write(force)
    )
    return this.saving
  }

  private async write(force: boolean): Promise<void> {
    if (!this.dirty && !(force && !this.onDisk)) return
    this.dirty = false
    const tmp = `${this.file}.tmp-${process.pid}`
    try {
      await fs.mkdir(dirname(this.file), { recursive: true })
      await fs.writeFile(tmp, JSON.stringify(this.data))
      await fs.rename(tmp, this.file)
      this.onDisk = true
    } catch (error) {
      this.dirty = true
      throw error
    }
  }
}
