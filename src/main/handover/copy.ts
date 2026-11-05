import { createHash } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import type { HandoverFile, HandoverSource } from './source'

const gunzipAsync = promisify(gunzip)
const MAX_GUNZIP_BYTES = 1024 * 1024 * 1024 // 1 GiB

export interface HandoverCopyResult {
  from: 'account' | 'archive'
  /** Files now present in the target for this handover (written plus reused). */
  files: number
  /** Of those, files that were already there with identical content. */
  reused: number
  /** Bytes of the transcript as the target holds it (gzipped archive files count unzipped). */
  bytes: number
}

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

async function contentOf(file: HandoverFile): Promise<Buffer> {
  const raw = await fs.readFile(file.from)
  return file.gz ? await gunzipAsync(raw, { maxOutputLength: MAX_GUNZIP_BYTES }) : raw
}

/** Why a path is not safe, or undefined. `projects/` is the only place in a config dir a handover may add to (decision 90). */
function unsafeReason(relPath: string, targetProjects: string): string | undefined {
  if (relPath.length === 0 || isAbsolute(relPath) || relPath.startsWith('/') || relPath.includes('\\')) return 'is not a relative path'
  const parts = relPath.split('/')
  if (parts[0] !== 'projects' || parts.length < 3) return 'does not start with projects/'
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return 'climbs out of its folder'
  const to = resolve(targetProjects, ...parts.slice(1))
  if (!to.startsWith(targetProjects + sep)) return 'is outside the projects folder of the target account'
  return undefined
}

/** The deepest existing ancestor of `path` must really live below `root`: a symlinked folder may not lead elsewhere. */
async function assertInside(path: string, root: string): Promise<void> {
  let current = dirname(path)
  for (;;) {
    try {
      const real = await fs.realpath(current)
      if (real !== root && !real.startsWith(root + sep)) throw new Error(`${path} would be written outside the target account.`)
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      const parent = dirname(current)
      if (parent === current) return
      current = parent
    }
  }
}

/**
 * Decision 90, B11: copies the transcript files into `<targetConfigDir>/projects/...`. The one place Claunes adds files to a
 * config dir, narrowly: only new files, never an overwrite, never a delete, nothing outside `projects/`. `sourceDir` is
 * `~/.claude` (decision 65): it is never a target. Everything is checked before the first byte is written.
 */
export async function copyHandoverFiles(source: HandoverSource, targetConfigDir: string, sourceDir: string): Promise<HandoverCopyResult> {
  const target = resolve(targetConfigDir)
  const home = resolve(sourceDir)
  if (target === home || target.startsWith(home + sep)) throw new Error('Claunes does not copy into ~/.claude: it is the setup source for your profiles, not an account.')
  const targetProjects = join(target, 'projects')
  for (const file of source.files) {
    const reason = unsafeReason(file.relPath, targetProjects)
    if (reason) throw new Error(`Refusing to copy "${file.relPath}": it ${reason}.`)
  }
  let realTarget = target
  try {
    realTarget = await fs.realpath(target)
  } catch {
    // the account dir does not exist yet: nothing to resolve
  }

  // Pass 1: nothing is written until every target is either free or already holds the same bytes.
  const plan: { file: HandoverFile; to: string; reuse: boolean; bytes: number }[] = []
  for (const file of source.files) {
    const to = resolve(targetProjects, ...file.relPath.split('/').slice(1))
    await assertInside(to, realTarget)
    let existing: Awaited<ReturnType<typeof fs.lstat>> | undefined
    try {
      existing = await fs.lstat(to)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (!existing) {
      plan.push({ file, to, reuse: false, bytes: file.bytes })
      continue
    }
    const refuse = (): never => {
      throw new Error(`${file.relPath} already exists in the target account with other content. Nothing was copied.`)
    }
    if (!existing.isFile()) refuse()
    const content = await contentOf(file)
    if (sha256(content) !== sha256(await fs.readFile(to))) refuse()
    plan.push({ file, to, reuse: true, bytes: content.length })
  }

  // Pass 2: write, new files only.
  let bytes = 0
  for (const item of plan) {
    if (item.reuse) {
      bytes += item.bytes
      continue
    }
    try {
      await fs.mkdir(dirname(item.to), { recursive: true })
      if (item.file.gz) {
        const content = await contentOf(item.file)
        await fs.writeFile(item.to, content, { flag: 'wx', mode: 0o600 })
        bytes += content.length
      } else {
        await fs.copyFile(item.file.from, item.to, constants.COPYFILE_EXCL)
        bytes += (await fs.stat(item.to)).size
      }
    } catch (error) {
      throw new Error(`Copying ${item.file.relPath} failed: ${error instanceof Error ? error.message : String(error)}. Files already copied stay in the target account.`)
    }
  }
  return { from: source.kind, files: plan.length, reused: plan.filter((p) => p.reuse).length, bytes }
}
