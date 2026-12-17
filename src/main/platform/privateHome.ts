import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { win32 } from 'node:path'

// Slice 114a (decisions 1317-1327): on Windows Node ignores POSIX modes, so the data folders are made private with icacls
// (the user, SYSTEM and Administrators, inherited by everything inside) at every start. Nothing inside a folder is reset.

export interface PrivateHomeDeps {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  mkdir(path: string): void
  run(file: string, args: string[], timeoutMs: number): { status: number | null; stdout: string; stderr: string; timedOut: boolean }
}

export const PRIVATE_ACL_TIMEOUT_MS = 10_000

// Both tools by absolute path: in Git Bash `whoami` on the PATH is Git's own and has no /user.
export function windowsTool(env: NodeJS.ProcessEnv, name: 'whoami' | 'icacls'): string {
  return `${env['SystemRoot'] ?? 'C:\\Windows'}\\System32\\${name}.exe`
}

// A person's own account only: S-1-5-21-... is a local or Active Directory user, S-1-12-1-... a Microsoft Entra ID
// (Azure AD) user on an Entra-joined PC. Service accounts (S-1-5-18, S-1-5-20) stay refused.
export function parseUserSid(csv: string): string | null {
  const fields = csv.trim().split(',')
  const sid = fields[1]?.trim().replace(/^"|"$/g, '')
  return sid !== undefined && /^S-1-(5-21|12-1)(-\d+)+$/.test(sid) ? sid : null
}

let cachedSid: string | null = null

export function resetPrivateHomeCacheForTests(): void {
  cachedSid = null
}

function exitOf(r: { status: number | null; timedOut: boolean }): string {
  return r.timedOut || r.status === null ? 'timeout' : String(r.status)
}

export function ensurePrivateFolder(folder: string, deps: PrivateHomeDeps): string | null {
  if (deps.platform !== 'win32') return null
  try {
    deps.mkdir(folder)
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code
    return `could not create the folder (${typeof code === 'string' && code !== '' ? code : 'error'})`
  }
  if (cachedSid === null) {
    const who = deps.run(windowsTool(deps.env, 'whoami'), ['/user', '/fo', 'csv', '/nh'], PRIVATE_ACL_TIMEOUT_MS)
    const sid = who.timedOut || who.status !== 0 ? null : parseUserSid(who.stdout)
    if (sid === null) return `could not read your Windows account (whoami: ${exitOf(who)})`
    cachedSid = sid
  }
  const r = deps.run(
    windowsTool(deps.env, 'icacls'),
    [folder, '/inheritance:r', '/grant:r', `*${cachedSid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '/Q'],
    PRIVATE_ACL_TIMEOUT_MS
  )
  if (!r.timedOut && r.status === 0) return null
  const text = (r.stderr.trim() !== '' ? r.stderr : r.stdout).trim().slice(0, 300)
  return `icacls ${exitOf(r)}: ${text}`
}

function insideOrEqual(folder: string, parent: string): boolean {
  const rel = win32.relative(parent.toLowerCase(), folder.toLowerCase())
  return rel === '' || (!rel.startsWith('..') && !win32.isAbsolute(rel))
}

export function ensurePrivateFolders(folders: string[], deps: PrivateHomeDeps): { folder: string; reason: string } | null {
  for (let i = 0; i < folders.length; i++) {
    const folder = folders[i] as string
    if (i > 0 && insideOrEqual(folder, folders[i - 1] as string)) continue
    const reason = ensurePrivateFolder(folder, deps)
    if (reason !== null) return { folder, reason }
  }
  return null
}

export function defaultPrivateHomeDeps(): PrivateHomeDeps {
  return {
    platform: process.platform,
    env: process.env,
    mkdir: (path) => {
      mkdirSync(path, { recursive: true })
    },
    run: (file, args, timeoutMs) => {
      const r = spawnSync(file, args, { shell: false, timeout: timeoutMs, encoding: 'utf8', windowsHide: true })
      const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT'
      return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', timedOut }
    }
  }
}
