import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseSync } from 'rolldown/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { argvChangeIsCommentOnly, tripwireStrings, useParser } from '../scripts/lib/bumpReread.mjs'
import { loadParser } from '../scripts/lib/rereadParser.mjs'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 239a: the re-read script brings its own parser. Temp dirs and scratch git repos only; the install is a fake that links this
// repo's rolldown, so nothing is downloaded.
const root = resolve(__dirname, '..')
const REAL = join(root, 'node_modules', 'rolldown')
const VERSION: string = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages['node_modules/rolldown'].version
/** What this checkout's rolldown holds, read before any test links to it. */
const REAL_FILES = readdirSync(REAL, { recursive: true, encoding: 'utf8' })

const made: string[] = []
const links: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bump-reread-parser-')))
  made.push(dir)
  return dir
}

let said: string[] = []
beforeEach(() => {
  said = []
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => void said.push(String(line)))
})
afterEach(() => {
  vi.restoreAllMocks()
  removeTemps()
})

/** Every link under `dir`; none is followed. */
function linksIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isSymbolicLink()) return [path]
    return entry.isDirectory() ? linksIn(path) : []
  })
}

/**
 * The links first, only the links, then the trees: the recursive removal of Electron's Node takes a Windows junction for a folder and
 * empties what it points at, here this checkout's `node_modules/rolldown`. A tree that still holds a link is left where it is.
 */
function removeTemps(): void {
  try {
    for (const link of links.splice(0)) unlinkSync(link)
    for (const dir of made.splice(0)) {
      expect(linksIn(dir), 'a link is still in a temp tree that is about to be removed').toEqual([])
      rmGitTree(dir)
    }
  } finally {
    const gone = REAL_FILES.filter((file) => !existsSync(join(REAL, file)))
    expect(gone, "the cleanup deleted from this checkout's node_modules/rolldown: run npm ci").toEqual([])
  }
}

/** A repo of which only `package.json` matters. */
function repoWith(pin?: string): string {
  const dir = temp()
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ devDependencies: pin === undefined ? {} : { rolldown: pin } }))
  return dir
}

/** `<base>/node_modules/rolldown` is this repo's one. A junction needs no privilege on Windows, and POSIX ignores the type. */
function linkRolldown(base: string): void {
  const link = join(base, 'node_modules', 'rolldown')
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(REAL, link, 'junction')
  links.push(link)
}

describe('loadParser', () => {
  it('takes the repo\'s own rolldown in the pinned version and installs nothing', async () => {
    const repo = repoWith(VERSION)
    linkRolldown(repo)
    const install = vi.fn()
    const parse = await loadParser({ repo, cacheRoot: temp(), install })
    expect(parse('a.ts', 'const a: number = 1').errors).toEqual([])
    expect(install).not.toHaveBeenCalled()
    expect(said).toEqual([])
  })

  it('installs the pinned version into the cache when the repo has none, once, and never into the repo', async () => {
    const repo = repoWith(VERSION)
    const cacheRoot = temp()
    const folder = join(cacheRoot, `rolldown-${VERSION}`)
    let manifest = ''
    const install = vi.fn((into: string) => {
      manifest = readFileSync(join(into, 'package.json'), 'utf8')
      linkRolldown(into)
    })
    const parse = await loadParser({ repo, cacheRoot, install })
    expect(parse('a.ts', 'const a: number = 1').errors).toEqual([])
    expect(install.mock.calls).toEqual([[folder, [`rolldown@${VERSION}`]]])
    expect(JSON.parse(manifest)).toEqual({ private: true })
    expect(said).toEqual([`bump-reread: rolldown ${VERSION} from ${folder}`])

    await loadParser({ repo, cacheRoot, install })
    expect(install).toHaveBeenCalledTimes(1)
    expect(existsSync(join(repo, 'node_modules'))).toBe(false)
  })

  it('does not take a repo copy of another version', async () => {
    const repo = repoWith(VERSION)
    const other = join(repo, 'node_modules', 'rolldown')
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, 'package.json'), JSON.stringify({ name: 'rolldown', version: '0.0.1', exports: { './utils': './utils.mjs', './package.json': './package.json' } }))
    writeFileSync(join(other, 'utils.mjs'), "export const parseSync = () => ({ program: 'the old copy', errors: [] })\n")
    const install = vi.fn(linkRolldown)
    const parse = await loadParser({ repo, cacheRoot: temp(), install })
    expect(install).toHaveBeenCalledTimes(1)
    expect(parse('a.ts', 'const a = 1').program).not.toBe('the old copy')
  })

  it('rejects a pin that is not one exact version', async () => {
    const install = vi.fn()
    for (const repo of [repoWith('^1.2.16'), repoWith()]) {
      await expect(loadParser({ repo, cacheRoot: temp(), install })).rejects.toThrow('package.json does not pin rolldown to an exact version')
    }
    expect(install).not.toHaveBeenCalled()
  })

  it('reports a failed install with the first line of npm\'s stderr', async () => {
    const install = (): void => {
      throw Object.assign(new Error('Command failed: npm install'), { stderr: 'npm error code E404\nnpm error 404 Not Found\n' })
    }
    await expect(loadParser({ repo: repoWith(VERSION), cacheRoot: temp(), install })).rejects.toThrow(
      new Error(`could not install rolldown ${VERSION}: npm error code E404`)
    )
  })
})

describe('useParser', () => {
  it('lets the lib refuse to parse without a parser, until one is given again', () => {
    const source = "expect(code).toContain('x')"
    try {
      useParser(null)
      expect(() => tripwireStrings(source)).toThrow('no parser: call useParser first')
      expect(() => argvChangeIsCommentOnly('@@ -1 +1 @@\n-// a\n+// b\n')).toThrow('no parser: call useParser first')
    } finally {
      useParser(parseSync)
    }
    expect(tripwireStrings(source)).toEqual(['x'])
  })
})

describe('the script in a checkout without rolldown', () => {
  /** The script and its libraries in a folder of their own, with no `node_modules` anywhere above it, and a temp folder of its own. */
  function checkout(): { run: (...args: string[]) => { status: number | null; out: string; err: string }; cache: string } {
    const dir = temp()
    for (const file of ['bump-reread.mjs', 'lib/bumpReread.mjs', 'lib/rereadParser.mjs', 'lib/githubWatch.mjs', 'lib/sliceQueue.mjs', 'lib/prHead.mjs']) {
      mkdirSync(dirname(join(dir, 'scripts', file)), { recursive: true })
      copyFileSync(join(root, 'scripts', file), join(dir, 'scripts', file))
    }
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ devDependencies: { rolldown: VERSION } }))
    const tmp = temp()
    const gh = join(tmp, 'gh.mjs')
    writeFileSync(
      gh,
      `if (process.argv[2] === 'pr') process.stdout.write(${JSON.stringify(JSON.stringify({ author: { login: 'app/github-actions' }, headRefName: 'agents/claude-0.3.357', isCrossRepository: false, headRefOid: 'c'.repeat(40) }))})\n`
    )
    // TMPDIR is what tmpdir() reads on POSIX, TEMP and TMP on Windows.
    const env = { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp, BUMP_REREAD_GH: gh }
    const run = (...args: string[]): { status: number | null; out: string; err: string } => {
      const r = spawnSync(process.execPath, [join(dir, 'scripts', 'bump-reread.mjs'), ...args], { encoding: 'utf8', env })
      return { status: r.status, out: r.stdout, err: r.stderr }
    }
    return { run, cache: join(tmp, 'dozer-bump-reread-tools') }
  }

  /** A bump branch with one comment edit of `argv.ts` on top of what it tracks: only a parser can tell it is one. */
  function bumpWorktree(): string {
    const dir = temp()
    const git = (...args: string[]): void => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' })
      if (r.status !== 0) throw new Error(r.stderr)
    }
    const argv = join(dir, 'src', 'main', 'setups', 'argv.ts')
    git('init', '-q', '-b', 'bump')
    mkdirSync(dirname(argv), { recursive: true })
    writeFileSync(argv, "// read for 0.3.355\nexport const a = 'x'\n")
    git('add', '-A')
    git('commit', '-qm', 'bump')
    git('remote', 'add', 'origin', '.')
    git('update-ref', 'refs/remotes/origin/agents/claude-0.3.357', 'HEAD')
    git('checkout', '-q', '--track', '-b', 'reread', 'origin/agents/claude-0.3.357')
    writeFileSync(argv, "// read for 0.3.357\nexport const a = 'x'\n")
    git('commit', '-qam', 're-read')
    return dir
  }

  it('check-push brings the parser from the cache and answers as usual', () => {
    const { run, cache } = checkout()
    const folder = join(cache, `rolldown-${VERSION}`)
    linkRolldown(folder)
    const got = run('check-push', bumpWorktree())
    expect(got).toMatchObject({ status: 0, out: 'check-push: allowed\n' })
    expect(got.err).toBe(`bump-reread: rolldown ${VERSION} from ${folder}\n`)
  })

  it('mark loads no parser', () => {
    const { run, cache } = checkout()
    const got = run('mark', '178', 'c'.repeat(40), '--verdict', 'LAND')
    expect(got).toMatchObject({ status: 0, err: '' })
    expect(existsSync(cache)).toBe(false)
  })
})
