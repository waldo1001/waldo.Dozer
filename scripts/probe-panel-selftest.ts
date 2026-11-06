/**
 * Self-test of the path checks of the slice 17a probes (`probe-panel-common.ts`: `checkScratchPath`, `checkFixtureRoot`). It uses
 * STAND-INS only: a folder it makes with `mkdtemp` in the temp dir holds a fake HOME (`.claude`, `.claunes`, `.clauth`, `.claude.json`),
 * a folder without the probe marker, a symlink, and so on. The checks only read; nothing is wiped, deleted or written outside the stand-ins.
 * No `claude`, no network, no keychain.
 *
 *   node_modules/.bin/rolldown scripts/probe-panel-selftest.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/panel-selftest.mjs
 *   node out/probe/panel-selftest.mjs
 */
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { check, checkFixtureRoot, checkScratchPath, defaultWhere, exitCode, FIXTURE_MARKER, makeFixture, realResolve, type Where } from './probe-panel-common'

let cases = 0

const base = realResolve(mkdtempSync(join(tmpdir(), 'probe-panel-selftest-')))
const fakeHome = join(base, 'fakehome')
const dirs = ['.claude', '.claunes', '.clauth'].map((n) => join(fakeHome, n))
for (const d of dirs) mkdirSync(d, { recursive: true })
writeFileSync(join(fakeHome, '.claude.json'), '{}')
const outside = join(base, 'outside-target')
mkdirSync(outside)
// The stand-in "temp dir" is a sub-folder, so the fake HOME and the outside target sit beside it (outside it) or inside it as needed.
const scratch = join(base, 'scratch')
mkdirSync(scratch)
const where: Where = { scratchRoots: [scratch], real: [...dirs, join(fakeHome, '.claude.json')] }
// A second stand-in where the fake HOME is INSIDE the scratch root, so only the overlap rule can refuse it.
const where2: Where = { scratchRoots: [base], real: where.real }

const refused = (name: string, f: () => unknown, reason?: RegExp): void => {
  cases += 1
  let msg = ''
  try {
    f()
  } catch (e) {
    msg = e instanceof Error ? e.message : String(e)
  }
  check(`refused: ${name}`, msg !== '' && (reason === undefined || reason.test(msg)), msg.replace(base, '<base>').slice(0, 110))
}
const allowed = (name: string, f: () => unknown): void => {
  cases += 1
  let msg = ''
  try {
    f()
  } catch (e) {
    msg = e instanceof Error ? e.message : String(e)
  }
  check(`allowed: ${name}`, msg === '', msg.replace(base, '<base>').slice(0, 110))
}

// the cases of the review, against the REAL defaults (only reads the real paths to compare, writes nothing)
const real = defaultWhere()
refused('/ (default where)', () => checkScratchPath('/', real))
refused('. (the repo, outside the temp dir)', () => checkScratchPath('.', real))
refused('/Applications', () => checkScratchPath('/Applications', real))
refused('the temp dir itself', () => checkScratchPath(real.scratchRoots[0] ?? '/', real))
refused('~/.claude.json', () => checkScratchPath(join(process.env['HOME'] ?? '/nonexistent-home', '.claude.json'), real))
refused('~/.CLAUDE (case-folded)', () => checkScratchPath(join(process.env['HOME'] ?? '/nonexistent-home', '.CLAUDE'), real))
refused('~/.Claunes (case-folded)', () => checkScratchPath(join(process.env['HOME'] ?? '/nonexistent-home', '.Claunes'), real))

// stand-ins
allowed('a new folder inside the scratch root', () => checkFixtureRoot(join(scratch, 'new-root'), where))
refused('the scratch root itself', () => checkScratchPath(scratch, where))
refused('outside the scratch root', () => checkScratchPath(join(base, 'elsewhere'), where))
refused('fake ~/.claude.json (file)', () => checkScratchPath(join(fakeHome, '.claude.json'), where2))
refused('fake ~/.CLAUDE (case-folded)', () => checkScratchPath(join(fakeHome, '.CLAUDE'), where2))
refused('fake ~/.Claunes (case-folded)', () => checkScratchPath(join(fakeHome, '.Claunes'), where2))
refused('fake ~/.clauth/sub', () => checkScratchPath(join(dirs[2] ?? '', 'sub'), where2))
refused('the fake HOME (it contains a real location)', () => checkScratchPath(fakeHome, where2))

symlinkSync(outside, join(scratch, 'link-out'))
refused('a symlink inside the scratch root that leads outside', () => checkScratchPath(join(scratch, 'link-out'), where))
refused('a path below such a symlink', () => checkScratchPath(join(scratch, 'link-out', 'x'), where))
symlinkSync(dirs[0] ?? '', join(base, 'link-claude'))
refused('a symlink to the fake ~/.claude', () => checkScratchPath(join(base, 'link-claude'), where2))
refused('a symlink root is never a fixture root', () => checkFixtureRoot(join(scratch, 'link-out'), { scratchRoots: [base], real: [] }))

mkdirSync(join(scratch, 'full'))
writeFileSync(join(scratch, 'full', 'precious.txt'), 'not a probe folder')
refused('a non-empty folder without the probe marker', () => checkFixtureRoot(join(scratch, 'full'), where))
mkdirSync(join(scratch, 'empty'))
allowed('an empty existing folder', () => checkFixtureRoot(join(scratch, 'empty'), where))
mkdirSync(join(scratch, 'marked'))
writeFileSync(join(scratch, 'marked', FIXTURE_MARKER), '')
writeFileSync(join(scratch, 'marked', 'x'), '')
allowed('a non-empty folder WITH the probe marker', () => checkFixtureRoot(join(scratch, 'marked'), where))
writeFileSync(join(scratch, 'afile'), '')
refused('a file as the fixture root', () => checkFixtureRoot(join(scratch, 'afile'), where))

// `makeFixture` must refuse a root that would split or break PATH, before it creates or deletes anything (the root does not exist here).
refused('makeFixture: a colon in the root (it would split PATH and put the real security first)', () => makeFixture(join(scratch, 'a:b'), where), /colon/)
refused('makeFixture: a quote in the root', () => makeFixture(join(scratch, "it's"), where), /colon, a quote/)

console.log(`${cases} cases`)
console.log(`stand-ins live in ${base.replace(tmpdir(), '<tmpdir>')} (left in place; nothing was deleted)`)
process.exit(exitCode())
