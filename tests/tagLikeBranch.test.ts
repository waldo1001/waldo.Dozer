import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch } from './fakes/tagLikeBranch'

// The helper pushes a tag, so it must refuse every repo that is not a scratch one. `outside` stands for such a repo: the temp folder is set to
// `temp` for the call, so a helper that does not refuse still tags only a repo of this test.
const tops: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const top of tops.splice(0)) rmGitTree(top)
})

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()

function setup(cloneIn: string, originIn: string) {
  const top = mkdtempSync(join(tmpdir(), 'dozer-tag-'))
  tops.push(top)
  for (const name of ['temp', 'outside']) mkdirSync(join(top, name))
  symlinkSync(join(top, 'outside'), join(top, 'temp/link'), 'junction')
  const origin = join(top, originIn, 'origin.git')
  const clone = join(top, cloneIn, 'clone')
  git(top, 'init', '-q', '--bare', '-b', 'main', origin)
  git(top, 'clone', '-q', origin, clone)
  git(clone, 'checkout', '-q', '-B', 'main')
  git(clone, 'commit', '-q', '--allow-empty', '-m', 'first')
  git(clone, 'push', '-q', 'origin', 'main')
  for (const name of ['TMPDIR', 'TMP', 'TEMP']) vi.stubEnv(name, join(top, 'temp'))
  return { clone, tag: () => tagLikeBranch(clone, 'main', git(clone, 'rev-parse', 'HEAD')), tags: () => git(origin, 'tag', '--list') }
}

describe('tagLikeBranch', () => {
  it('tags the origin of a clone when both are in the temp folder', () => {
    const s = setup('temp', 'temp')
    s.tag()
    expect(s.tags()).toBe('main')
  })

  it.each([
    ['a clone outside it', 'outside', 'temp'],
    ['an origin outside it, such as a clone of the real repo has', 'temp', 'outside'],
    ['an origin behind a link that leads outside it', 'temp', 'temp/link']
  ])('refuses %s and pushes no tag', (_what, cloneIn, originIn) => {
    const s = setup(cloneIn, originIn)
    expect(s.tag).toThrow('not a scratch repo')
    expect(s.tags()).toBe('')
  })

  it('refuses an origin that is not a path', () => {
    const s = setup('temp', 'temp')
    git(s.clone, 'remote', 'set-url', 'origin', 'https://example.invalid/x.git')
    expect(s.tag).toThrow('not a scratch repo')
  })
})
