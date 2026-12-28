import { execFileSync } from 'node:child_process'
import { isAbsolute } from 'node:path'

/**
 * Puts a tag at `sha` on the local origin of a scratch clone, called what the clone calls a branch (`origin/main`, `origin/slice-claims`, `main`),
 * and fetches it. git then takes the short name for the tag, which this checks, so a test that uses it cannot pass without the tag.
 * Scratch repos only: an origin that is not a folder is refused, and git may use no other protocol.
 */
export function tagLikeBranch(clone: string, name: string, sha: string): void {
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: clone, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' } }).trim()
  const origin = git('remote', 'get-url', 'origin')
  if (!isAbsolute(origin)) throw new Error(`not a scratch origin: ${origin}`)
  git('fetch', '--quiet', 'origin')
  git('push', '--quiet', 'origin', `${sha}:refs/tags/${name}`)
  git('fetch', '--quiet', '--tags', 'origin')
  const found = git('rev-parse', name)
  if (found !== sha) throw new Error(`${name} is ${found}, not the tag at ${sha}`)
}
