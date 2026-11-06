import { isAbsolute, resolve } from 'node:path'

/** Slice 17b (Environment): the branch of a project, read from `.git/HEAD`. Never runs `git`: a repo's own config can make git run programs. */
export interface GitFs {
  /** The file's text, or undefined when it cannot be read (missing, a directory, no access). */
  readFile(path: string): string | undefined
}

const HEX = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

function parseHead(text: string | undefined): string | null {
  if (text === undefined) return null
  const line = text.split('\n', 1)[0]?.trim() ?? ''
  const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(line)
  if (ref) return ref[1] as string
  if (HEX.test(line)) return `${line.slice(0, 7)} (detached)`
  return null
}

export function readBranch(projectPath: string, fs: GitFs): string | null {
  const direct = fs.readFile(resolve(projectPath, '.git', 'HEAD'))
  if (direct !== undefined) return parseHead(direct)
  const pointer = fs.readFile(resolve(projectPath, '.git'))
  const target = pointer === undefined ? null : /^gitdir:\s*(.+)$/m.exec(pointer)?.[1]?.trim()
  if (!target) return null
  const dir = isAbsolute(target) ? target : resolve(projectPath, target)
  return parseHead(fs.readFile(resolve(dir, 'HEAD')))
}
