import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, sep } from 'node:path'

const gitOf =
  (clone: string) =>
  (...args: string[]): string =>
    execFileSync('git', args, { cwd: clone, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' } }).trim()

/** Refuses a clone, its git folder or its origin outside the temp folder, links followed: a clone of the real repo would get the tag too. */
function scratchOnly(clone: string): void {
  const git = gitOf(clone)
  const origin = git('remote', 'get-url', 'origin')
  const temp = realpathSync.native(tmpdir()) + sep
  for (const path of [clone, git('rev-parse', '--path-format=absolute', '--git-common-dir'), origin]) {
    if (!isAbsolute(path) || !realpathSync.native(path).startsWith(temp)) throw new Error(`not a scratch repo: ${path} is not in ${temp}`)
  }
}

/**
 * Puts a tag at `sha` on the local origin of a scratch clone, called what the clone calls a branch (`origin/main`, `origin/slice-claims`, `main`),
 * and fetches it. git then takes the short name for the tag, which this checks, so a test that uses it cannot pass without the tag.
 * Scratch repos in the temp folder only, and git may use no other protocol than a local path.
 */
export function tagLikeBranch(clone: string, name: string, sha: string): void {
  scratchOnly(clone)
  const git = gitOf(clone)
  git('fetch', '--quiet', 'origin')
  git('push', '--quiet', 'origin', `${sha}:refs/tags/${name}`)
  git('fetch', '--quiet', '--tags', 'origin')
  const found = git('rev-parse', name)
  if (found !== sha) throw new Error(`${name} is ${found}, not the tag at ${sha}`)
}

/**
 * Main of origin moved on after `old`, there is a tag `main` at `old`, and the clone did not fetch since: `git fetch origin main` then takes the
 * tag and leaves `refs/remotes/origin/main` at `old`. The caller moves main on first, which this checks.
 */
export function tagMainWhereItWas(clone: string, old: string): void {
  tagLikeBranch(clone, 'main', old)
  const git = gitOf(clone)
  if (git('rev-parse', 'refs/remotes/origin/main') === old) throw new Error(`main of origin is still at ${old}`)
  git('update-ref', 'refs/remotes/origin/main', old)
}
