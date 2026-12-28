import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { oldProof, redProof, type VitestReport } from '../scripts/lib/fixGates.mjs'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 251b (decisions 2727, 2730): the proof of a fix. The pure judgement, scripts/fix-gates.mjs on a scratch repo with a fake `npm`, and
// the facts it reads from a real vitest run. No network and nothing is posted anywhere.
const root = resolve(__dirname, '..')
const SCRIPT = join(root, 'scripts', 'fix-gates.mjs')
const VITEST = join(root, 'node_modules', 'vitest', 'vitest.mjs')

const made: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'fix-gates-test-')))
  made.push(dir)
  return dir
}
// The scratch repos hold git objects, which git makes read-only; Windows refuses to unlink those (EPERM). No tree here holds a link.
afterAll(() => {
  for (const dir of made.splice(0)) rmGitTree(dir)
})

/** A report as vitest writes it: per file its status and its tests. */
type Files = [file: string, status: 'passed' | 'failed', tests: [name: string, status: string][]][]
const report = (files: Files): VitestReport => ({
  testResults: files.map(([name, status, tests]) => ({ name, status, assertionResults: tests.map(([fullName, s]) => ({ fullName, status: s })) }))
})
const one = (status: string, fileStatus: 'passed' | 'failed' = status === 'failed' ? 'failed' : 'passed'): VitestReport => report([['tests/a.test.ts', fileStatus, [['a fails on an empty name', status]]]])

describe('redProof', () => {
  it('proves a test that failed without the fix and passed with it', () => {
    expect(redProof(one('failed'), one('passed'))).toEqual({ ok: true, reason: null, proven: ['a fails on an empty name'] })
  })

  it('names the test that fails with the fix too', () => {
    expect(redProof(one('failed'), one('failed'))).toEqual({ ok: false, reason: 'red-on-main: a fails on an empty name also fails with the fix', proven: [] })
  })

  it('does not prove a test that passes without the fix and with it', () => {
    expect(redProof(one('passed'), one('passed'))).toEqual({ ok: false, reason: 'red-on-main: no test fails without the fix', proven: [] })
  })

  it('says that no test fails without the fix before it names one that fails with it', () => {
    expect(redProof(one('passed'), one('failed')).reason).toBe('red-on-main: no test fails without the fix')
  })

  it('does not prove a file that does not load and has no test', () => {
    const broken = report([['tests/a.test.ts', 'failed', []]])
    expect(redProof(broken, one('passed'))).toEqual({ ok: false, reason: 'red-on-main: no test fails without the fix', proven: [] })
  })

  it('does not prove a test that did not run with the fix', () => {
    expect(redProof(one('failed'), one('skipped')).reason).toBe('red-on-main: no test fails without the fix')
    expect(redProof(one('failed'), report([])).reason).toBe('red-on-main: no test fails without the fix')
  })

  it('takes a test as one by its file and its full name', () => {
    const green = report([['tests/other.test.ts', 'passed', [['a fails on an empty name', 'passed']]]])
    expect(redProof(one('failed'), green).ok).toBe(false)
  })

  it('refuses any failed test with the fix, also beside a proven one, and also a second copy of a name', () => {
    const red = report([['tests/a.test.ts', 'failed', [['one', 'failed'], ['two', 'passed']]]])
    const green = report([['tests/a.test.ts', 'failed', [['one', 'passed'], ['two', 'failed']]]])
    expect(redProof(red, green)).toEqual({ ok: false, reason: 'red-on-main: two also fails with the fix', proven: [] })
    const twice = report([['tests/a.test.ts', 'failed', [['one', 'passed'], ['one', 'failed']]]])
    expect(redProof(red, twice).reason).toBe('red-on-main: one also fails with the fix')
  })

  it('lists every proven test, in the order of the run', () => {
    const red = report([['tests/a.test.ts', 'failed', [['one', 'failed'], ['two', 'passed'], ['three', 'failed']]]])
    const green = report([['tests/a.test.ts', 'passed', [['one', 'passed'], ['two', 'passed'], ['three', 'passed']]]])
    expect(redProof(red, green).proven).toEqual(['one', 'three'])
  })
})

describe('oldProof', () => {
  const old = report([['tests/a.test.ts', 'passed', [['one', 'passed'], ['two', 'passed'], ['off', 'skipped'], ['later', 'todo']]]])
  const green = (tests: [string, string][]): VitestReport => report([['tests/a.test.ts', 'passed', tests]])
  const kept: [string, string][] = [['one', 'passed'], ['two', 'passed'], ['off', 'skipped'], ['later', 'todo'], ['new', 'passed']]

  it('keeps every test of main: the ones that passed still do, and a skipped one stays where it was', () => {
    expect(oldProof(old, green(kept))).toEqual({ ok: true, reason: null, kept: 2 })
  })

  it('names a test of main that fails with the fix', () => {
    const failing = report([['tests/a.test.ts', 'failed', [['one', 'passed'], ['two', 'failed']]]])
    expect(oldProof(failing, green(kept))).toEqual({ ok: false, reason: 'old-tests: two of main fails with the fix', kept: 0 })
  })

  it('names a test that is gone', () => {
    expect(oldProof(old, green(kept.filter(([name]) => name !== 'two')))).toEqual({ ok: false, reason: 'old-tests: two is gone', kept: 0 })
    expect(oldProof(old, green(kept.filter(([name]) => name !== 'off'))).reason).toBe('old-tests: off is gone')
  })

  it('counts a test as gone that only the PR skips, also a todo', () => {
    const skipped = kept.map(([n, s]): [string, string] => [n, n === 'two' ? 'skipped' : s])
    expect(oldProof(old, green(skipped)).reason).toBe('old-tests: two is gone')
    expect(oldProof(old, green(kept.map(([n, s]): [string, string] => [n, n === 'one' ? 'todo' : s]))).reason).toBe('old-tests: one is gone')
  })

  it('counts each copy of a name', () => {
    const two = report([['tests/a.test.ts', 'passed', [['x', 'passed'], ['x', 'passed']]]])
    expect(oldProof(two, report([['tests/a.test.ts', 'passed', [['x', 'passed'], ['x', 'passed']]]])).ok).toBe(true)
    expect(oldProof(two, report([['tests/a.test.ts', 'passed', [['x', 'passed']]]])).reason).toBe('old-tests: x is gone')
    expect(oldProof(two, report([['tests/a.test.ts', 'passed', [['x', 'passed'], ['x', 'skipped']]]])).reason).toBe('old-tests: x is gone')
  })

  it('takes a test as one by its file and its full name', () => {
    expect(oldProof(old, report([['tests/b.test.ts', 'passed', kept]])).reason).toBe('old-tests: one is gone')
  })

  it('names a file that does not load: one without tests, and one whose hook failed', () => {
    const broken = report([['tests/a.test.ts', 'failed', []]])
    expect(oldProof(broken, green(kept))).toEqual({ ok: false, reason: 'old-tests: tests/a.test.ts of main does not load with the fix', kept: 0 })
    const hook = report([['tests/a.test.ts', 'failed', [['one', 'skipped'], ['two', 'skipped']]]])
    expect(oldProof(hook, green(kept)).reason).toBe('old-tests: tests/a.test.ts of main does not load with the fix')
  })

  // A worker that dies (out of memory, abort, a signal) leaves a file that says `passed`: its tests are `pending`, or there is none.
  it('names a file whose worker died, although the report calls it passed', () => {
    const line = 'old-tests: tests/a.test.ts of main does not load with the fix'
    const died = report([['tests/a.test.ts', 'passed', [['one', 'pending'], ['two', 'pending'], ['off', 'pending'], ['later', 'pending']]]])
    expect(oldProof(died, green(kept))).toEqual({ ok: false, reason: line, kept: 0 })
    const half = report([['tests/a.test.ts', 'passed', [['one', 'passed'], ['two', 'pending']]]])
    expect(oldProof(half, green(kept)).reason).toBe(line)
    expect(oldProof(report([['tests/a.test.ts', 'passed', []]]), green(kept)).reason).toBe(line)
    // One whole file beside it does not make up for it.
    const beside = report([['tests/b.test.ts', 'passed', [['b', 'passed']]], ['tests/a.test.ts', 'passed', []]])
    expect(oldProof(beside, report([['tests/b.test.ts', 'passed', [['b', 'passed']]]])).reason).toBe(line)
  })

  it('names a failed test before a file that does not load, and that before a test that is gone', () => {
    const both = report([['tests/b.test.ts', 'failed', []], ['tests/a.test.ts', 'failed', [['one', 'failed']]]])
    expect(oldProof(both, report([])).reason).toBe('old-tests: one of main fails with the fix')
    const load = report([['tests/b.test.ts', 'passed', [['gone', 'passed']]], ['tests/a.test.ts', 'failed', []]])
    expect(oldProof(load, report([])).reason).toBe('old-tests: tests/a.test.ts of main does not load with the fix')
  })
})

// ---------------------------------------------------------------- the script

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' }
  })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.trim()
}

function write(dir: string, files: Record<string, string | null>): void {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) rmSync(join(dir, path))
    else {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
  }
}

/** Every file under `folder` with its text. */
function snapshot(dir: string, folder: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (at: string): void => {
    if (!existsSync(join(dir, at))) return
    for (const entry of readdirSync(join(dir, at), { withFileTypes: true })) {
      const path = `${at}/${entry.name}`
      if (entry.isDirectory()) walk(path)
      else out[path] = readFileSync(join(dir, path), 'utf8')
    }
  }
  walk(folder)
  return out
}

/** The base of the branch, on main. */
const BASE: Record<string, string> = {
  'src/app.ts': 'base app\n',
  'src/gone.ts': 'base gone\n',
  'tests/a.test.ts': 'base a\n',
  'tests/b.test.ts': 'base b\n',
  'tests/c.test.ts': 'base c\n',
  'tests/fakes/fake.ts': 'base fake\n',
  'README.md': 'base\n',
  '.gitignore': 'node_modules/\n'
}
/** A fix: it changes and adds in src/ and tests/ (also what is no test file). */
const FIX: Record<string, string | null> = {
  'src/app.ts': 'fixed app\n',
  'src/added.ts': 'added\n',
  'src/gone.ts': null,
  'src/inside.test.ts': 'no test of the repo\n',
  'tests/a.test.ts': 'fixed a\n',
  'tests/deep/new.test.ts': 'new test\n',
  'tests/fakes/fake.ts': 'fixed fake\n',
  'tests/fakes/more.ts': 'more\n'
}
/** What main did after the branch left: the proof must not see any of it. */
const AFTER: Record<string, string | null> = { 'src/app.ts': 'main app\n', 'src/onmain.ts': 'main only\n', 'tests/a.test.ts': 'main a\n', 'tests/b.test.ts': null, 'tests/renamed.test.ts': 'base b\n' }

/** A checkout on the head of a fix branch, with `refs/remotes/origin/main` ahead of the point where the branch left. */
function scratch(fix: Record<string, string | null> = FIX, after: Record<string, string | null> = AFTER): string {
  const dir = temp()
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'core.autocrlf', 'false')
  write(dir, BASE)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'base')
  git(dir, 'checkout', '-q', '-b', 'fix/12-x')
  write(dir, fix)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'fix')
  git(dir, 'checkout', '-q', 'main')
  write(dir, after)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'after', '--allow-empty')
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(dir, 'checkout', '-q', '--detach', 'fix/12-x')
  return dir
}

/** The fake `npm`: writes down what it saw in src/ and tests/, then writes the report of its turn (none for `null`). */
const FAKE_NPM = `import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const lines = existsSync(process.env.FAKE_LOG) ? readFileSync(process.env.FAKE_LOG, 'utf8').split('\\n').filter(Boolean) : []
const snap = (folder) => {
  const out = {}
  const walk = (at) => {
    if (!existsSync(at)) return
    for (const e of readdirSync(at, { withFileTypes: true })) {
      if (e.isDirectory()) walk(at + '/' + e.name)
      else out[at + '/' + e.name] = readFileSync(at + '/' + e.name, 'utf8')
    }
  }
  walk(folder)
  return out
}
const args = process.argv.slice(2)
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, src: snap('src'), tests: snap('tests') }) + '\\n')
const turn = JSON.parse(readFileSync(process.env.FAKE_PLAN, 'utf8'))[lines.length]
const out = args.find((a) => a.startsWith('--outputFile='))?.slice('--outputFile='.length)
if (turn && turn.report !== null) {
  const names = (file) => join(realpathSync(process.cwd()), ...file.split('/'))
  writeFileSync(out, typeof turn.report === 'string' ? turn.report : JSON.stringify({ testResults: turn.report.map(([file, status, tests]) => ({ name: names(file), status, assertionResults: tests.map(([fullName, s]) => ({ fullName, status: s })) })) }))
}
console.log('fake npm output')
// Only the script that started this: never the test run itself.
if (turn?.killScript && process.ppid !== Number(process.env.TEST_PID)) process.kill(process.ppid, 'SIGKILL')
if (turn?.signal) process.kill(process.pid, 'SIGKILL')
process.exit(turn?.exit ?? 0)
`

type Turn = { report: Files | string | null; exit?: number; signal?: boolean; killScript?: boolean }
const A = 'tests/a.test.ts'
const NEW = 'tests/deep/new.test.ts'
const RED: Files = [[A, 'failed', [['a fixes it', 'failed'], ['a stays', 'passed']]], [NEW, 'failed', []]]
const GREEN: Files = [[A, 'passed', [['a fixes it', 'passed'], ['a stays', 'passed']]], [NEW, 'passed', [['new works', 'passed']]]]
const OLD: Files = [[A, 'passed', [['a stays', 'passed']]]]
const PLAN: Turn[] = [{ report: RED, exit: 1 }, { report: GREEN }, { report: OLD }]

interface Call {
  args: string[]
  src: Record<string, string>
  tests: Record<string, string>
}

function prove(dir: string, plan: Turn[] = PLAN, base = 'refs/remotes/origin/main', env: Record<string, string> = {}) {
  const tools = temp()
  const fake = join(tools, 'npm.mjs')
  writeFileSync(fake, FAKE_NPM)
  const data = join(tools, 'plan.json')
  writeFileSync(data, JSON.stringify(plan))
  const log = join(tools, 'log')
  const r = spawnSync(process.execPath, [SCRIPT, 'prove', '--dir', dir, '--base-ref', base], {
    encoding: 'utf8',
    env: { ...process.env, FIX_GATES_NPM: fake, FAKE_LOG: log, FAKE_PLAN: data, TEST_PID: String(process.pid), GIT_ALLOW_PROTOCOL: 'file', ...env }
  })
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Call) : []
  return { status: r.status, out: r.stdout, err: r.stderr, calls }
}

/** The worktree is the head of the PR again. */
const restored = (dir: string): void => {
  expect(snapshot(dir, 'src')).toEqual({ 'src/added.ts': 'added\n', 'src/app.ts': 'fixed app\n', 'src/inside.test.ts': 'no test of the repo\n' })
  expect(snapshot(dir, 'tests')).toEqual({
    'tests/a.test.ts': 'fixed a\n',
    'tests/b.test.ts': 'base b\n',
    'tests/c.test.ts': 'base c\n',
    'tests/deep/new.test.ts': 'new test\n',
    'tests/fakes/fake.ts': 'fixed fake\n',
    'tests/fakes/more.ts': 'more\n'
  })
  // The index too: a file the PR deletes must not be staged again.
  expect(git(dir, 'status', '--porcelain')).toBe('')
}

describe('fix-gates.mjs prove', () => {
  it('prints the proof: the proven tests, then the tests of main', () => {
    const { status, out } = prove(scratch())
    expect(status).toBe(0)
    expect(out).toBe('red-on-main: 1 tests fail without the fix and pass with it\n  a fixes it\nold-tests: 1 tests of main still pass\n')
  })

  it('runs the new and changed test files: without the fix, with it, then main\'s version of the changed ones', () => {
    const { calls } = prove(scratch())
    expect(calls.map((c) => c.args.slice(0, -1))).toEqual([
      ['test', '--', A, NEW, '--reporter=json'],
      ['test', '--', A, NEW, '--reporter=json'],
      ['test', '--', A, '--reporter=json']
    ])
    const reports = calls.map((c) => c.args.at(-1) as string)
    expect(reports.every((a) => a.startsWith('--outputFile=') && a.endsWith('.json'))).toBe(true)
    expect(new Set(reports).size).toBe(3)
  })

  it('has the src of the merge base in the first run, without the file the PR added, and everything else of the PR', () => {
    const { calls } = prove(scratch())
    expect(calls[0]!.src).toEqual({ 'src/app.ts': 'base app\n', 'src/gone.ts': 'base gone\n' })
    expect(calls[0]!.tests['tests/a.test.ts']).toBe('fixed a\n')
    expect(calls[0]!.tests['tests/fakes/fake.ts']).toBe('fixed fake\n')
  })

  it('has the PR\'s src and tests in the second run', () => {
    const { calls } = prove(scratch())
    expect(Object.keys(calls[1]!.src).sort()).toEqual(['src/added.ts', 'src/app.ts', 'src/inside.test.ts'])
    expect(calls[1]!.src['src/app.ts']).toBe('fixed app\n')
    expect(calls[1]!.tests['tests/a.test.ts']).toBe('fixed a\n')
  })

  it('has the tests of the merge base in the third run, without the files the PR added, and the src of the PR', () => {
    const { calls } = prove(scratch())
    expect(calls[2]!.tests).toEqual({ 'tests/a.test.ts': 'base a\n', 'tests/b.test.ts': 'base b\n', 'tests/c.test.ts': 'base c\n', 'tests/fakes/fake.ts': 'base fake\n' })
    expect(calls[2]!.src['src/app.ts']).toBe('fixed app\n')
    expect(calls[2]!.src['src/added.ts']).toBe('added\n')
  })

  it('leaves src and tests as the PR has them', () => {
    const dir = scratch()
    expect(prove(dir).status).toBe(0)
    restored(dir)
  })

  it('does not leave a test file the PR deletes staged, after the old run took it', () => {
    const dir = scratch({ 'src/app.ts': 'fixed app\n', 'tests/a.test.ts': 'fixed a\n', 'tests/b.test.ts': null })
    expect(prove(dir).calls).toHaveLength(3)
    expect(git(dir, 'status', '--porcelain')).toBe('')
  })

  it('can run again on the same checkout', () => {
    const dir = scratch()
    const first = prove(dir)
    const second = prove(dir)
    expect([second.status, second.out]).toEqual([0, first.out])
    restored(dir)
  })

  it('leaves the old run out when no existing test file changed', () => {
    const dir = scratch({ 'src/app.ts': 'fixed app\n', 'tests/deep/new.test.ts': 'new test\n' })
    const { status, out, calls } = prove(dir, [
      { report: [[NEW, 'failed', [['new works', 'failed']]]] },
      { report: [[NEW, 'passed', [['new works', 'passed']]]] }
    ])
    expect(status).toBe(0)
    expect(out).toBe('red-on-main: 1 tests fail without the fix and pass with it\n  new works\nold-tests: no existing test file changed\n')
    expect(calls.map((c) => c.args[2])).toEqual([NEW, NEW])
  })

  it('lists at most 10 of the proven tests', () => {
    const names = Array.from({ length: 12 }, (_, i) => `case ${i + 1}`)
    const all = (status: string): Files => [[A, status === 'failed' ? 'failed' : 'passed', names.map((n): [string, string] => [n, status])]]
    const { status, out } = prove(scratch(), [{ report: all('failed') }, { report: all('passed') }, { report: OLD }])
    // The old test is not among them, so it is gone: judged after the red proof.
    expect(status).toBe(1)
    expect(out).toBe('old-tests: a stays is gone\n')
    const withStays: Files = [[A, 'passed', [...names.map((n): [string, string] => [n, 'passed']), ['a stays', 'passed']]]]
    const kept = prove(scratch(), [{ report: all('failed') }, { report: withStays }, { report: OLD }])
    expect(kept.status).toBe(0)
    expect(kept.out.split('\n')).toEqual(['red-on-main: 12 tests fail without the fix and pass with it', ...names.slice(0, 10).map((n) => `  ${n}`), 'old-tests: 1 tests of main still pass', ''])
  })

  it('stops without a run when no test file is new or changed', () => {
    const { status, out, calls } = prove(scratch({ 'src/app.ts': 'fixed app\n', 'tests/fakes/fake.ts': 'fixed fake\n', 'src/inside.test.ts': 'x\n' }))
    expect([status, out]).toEqual([1, 'red-on-main: no test file is new or changed\n'])
    expect(calls).toEqual([])
  })

  it('does not count a test file the PR deletes as changed', () => {
    const { status, out } = prove(scratch({ 'src/app.ts': 'fixed app\n', 'tests/a.test.ts': null }))
    expect([status, out]).toEqual([1, 'red-on-main: no test file is new or changed\n'])
  })

  it('stops without a run when the PR changes no file under src/', () => {
    const { status, out, calls } = prove(scratch({ 'tests/a.test.ts': 'fixed a\n', 'README.md': 'x\n' }))
    expect([status, out]).toEqual([1, 'red-on-main: the PR changes no file under src/\n'])
    expect(calls).toEqual([])
  })

  it('counts a deleted file under src/ as a change of src/', () => {
    const dir = scratch({ 'src/gone.ts': null, 'tests/a.test.ts': 'fixed a\n' })
    expect(prove(dir).calls.length).toBeGreaterThan(0)
  })

  it('counts a renamed test as deleted and new, not as changed', () => {
    const dir = scratch({ 'src/app.ts': 'fixed app\n', 'tests/a.test.ts': null, 'tests/moved.test.ts': 'base a\n' })
    const { calls } = prove(dir, [{ report: [['tests/moved.test.ts', 'failed', [['m', 'failed']]]] }, { report: [['tests/moved.test.ts', 'passed', [['m', 'passed']]]] }])
    expect(calls.map((c) => c.args[2])).toEqual(['tests/moved.test.ts', 'tests/moved.test.ts'])
  })

  it('takes the merge base, not the tip of the base ref', () => {
    // main changed src/app.ts and tests/a.test.ts after the branch left; neither shows in a run, nor do they make the PR's own list.
    const { calls } = prove(scratch())
    expect(calls[0]!.src['src/app.ts']).toBe('base app\n')
    expect(calls[0]!.src['src/onmain.ts']).toBeUndefined()
    expect(calls[2]!.tests['tests/a.test.ts']).toBe('base a\n')
    expect(calls[2]!.tests['tests/renamed.test.ts']).toBeUndefined()
    expect(calls[0]!.args.filter((a) => a.startsWith('tests/'))).toEqual([A, NEW])
  })

  it('says why the fix is not proven, and ignores the exit code of the red and the green run', () => {
    const passes: Turn[] = [{ report: GREEN, exit: 1 }, { report: GREEN, exit: 0 }, { report: OLD }]
    expect(prove(scratch(), passes).out).toBe('red-on-main: no test fails without the fix\n')
    const both: Turn[] = [{ report: RED }, { report: [[A, 'failed', [['a fixes it', 'failed']]]] }, { report: OLD }]
    const got = prove(scratch(), both)
    expect([got.status, got.out]).toEqual([1, 'red-on-main: a fixes it also fails with the fix\n'])
    const nonzero: Turn[] = [{ report: RED, exit: 1 }, { report: GREEN, exit: 1 }, { report: OLD }]
    expect(prove(scratch(), nonzero).status).toBe(0)
  })

  // An error no test catches (an unhandled rejection in the PR's src) shows in the exit code alone.
  it('wants the run of main\'s tests to end with exit 0', () => {
    const got = prove(scratch(), [...PLAN.slice(0, 2), { report: OLD, exit: 1 }])
    expect([got.status, got.out]).toEqual([1, "old-tests: the run of main's tests ended with exit 1\n"])
    expect(prove(scratch(), [...PLAN.slice(0, 2), { report: OLD, exit: 7 }]).out).toBe("old-tests: the run of main's tests ended with exit 7\n")
  })

  // A signal ends a process without an exit code on a Mac, where the job runs; Windows has none.
  it.skipIf(process.platform === 'win32')('refuses a run of main\'s tests that a signal ended', () => {
    const got = prove(scratch(), [...PLAN.slice(0, 2), { report: OLD, signal: true }])
    expect([got.status, got.out]).toEqual([1, "old-tests: the run of main's tests ended with exit SIGKILL\n"])
  })

  it('names what it knows about the old run before its exit code', () => {
    const failing = prove(scratch(), [...PLAN.slice(0, 2), { report: [[A, 'failed', [['a stays', 'failed']]]], exit: 1 }])
    expect(failing.out).toBe('old-tests: a stays of main fails with the fix\n')
    const died = prove(scratch(), [...PLAN.slice(0, 2), { report: [[A, 'passed', [['a stays', 'pending']]]], exit: 1 }])
    expect(died.out).toBe(`old-tests: ${A} of main does not load with the fix\n`)
    const left = prove(scratch(), [...PLAN.slice(0, 2), { report: [], exit: 1 }])
    expect(left.out).toBe(`old-tests: ${A} of main does not load with the fix\n`)
  })

  it('names a test of main that fails with the fix, a file that does not load and one the run left out, with its path in the repo', () => {
    const failing = prove(scratch(), [...PLAN.slice(0, 2), { report: [[A, 'failed', [['a stays', 'failed']]]] }])
    expect([failing.status, failing.out]).toEqual([1, 'old-tests: a stays of main fails with the fix\n'])
    const broken = prove(scratch(), [...PLAN.slice(0, 2), { report: [[A, 'failed', []]] }])
    expect(broken.out).toBe(`old-tests: ${A} of main does not load with the fix\n`)
    // A run that finds no test file also ends with a report, without any file in it.
    const left = prove(scratch(), [...PLAN.slice(0, 2), { report: [] }])
    expect([left.status, left.out]).toEqual([1, `old-tests: ${A} of main does not load with the fix\n`])
  })

  it.each([
    ['red', [{ report: null, exit: 1 }]],
    ['green', [{ report: RED }, { report: null }]],
    ['old', [{ report: RED }, { report: GREEN }, { report: null }]],
    ['red', [{ report: 'not json' }]],
    ['green', [{ report: RED }, { report: '{}' }]]
  ] as [string, Turn[]][])('exits 2 when the %s run gives no report, and leaves src and tests as the PR has them', (name, plan) => {
    const dir = scratch()
    const { status, out } = prove(dir, plan)
    expect([status, out]).toEqual([2, `fix-gates: the ${name} run gave no report\n`])
    restored(dir)
  })

  it('exits 2 when npm cannot be started', () => {
    const dir = scratch()
    const got = prove(dir, PLAN, 'refs/remotes/origin/main', { FIX_GATES_NPM: join(temp(), 'no-such-npm') })
    expect(got.status).toBe(2)
    restored(dir)
  })

  it.each([
    ['a changed file under src/', { 'src/app.ts': 'my own edit\n' }],
    ['a new file under tests/', { 'tests/draft.test.ts': 'draft\n' }]
  ])('does not touch a checkout with %s that is not committed', (_, edit) => {
    const dir = scratch()
    write(dir, edit)
    const got = prove(dir)
    expect(got.status).toBe(1)
    expect(got.err).toContain('has changes under src/ or tests/ that are not committed')
    expect(got.calls).toEqual([])
    for (const [path, text] of Object.entries(edit)) expect(readFileSync(join(dir, path), 'utf8')).toBe(text)
  })

  it('sees a new file under tests/ also when the user\'s git hides untracked files', () => {
    const dir = scratch()
    git(dir, 'config', 'status.showUntrackedFiles', 'no')
    write(dir, { 'tests/draft.test.ts': 'draft\n' })
    expect(prove(dir).status).toBe(1)
    expect(existsSync(join(dir, 'tests/draft.test.ts'))).toBe(true)
  })

  // A symlink needs a right of its own on Windows, where this job never runs.
  it.skipIf(process.platform === 'win32')('takes a checkout given through a link: vitest names the files by their real path', () => {
    const dir = scratch()
    const link = join(temp(), 'link')
    symlinkSync(dir, link)
    const got = prove(link, [...PLAN.slice(0, 2), { report: [[A, 'failed', []]] }])
    expect(got.out).toBe(`old-tests: ${A} of main does not load with the fix\n`)
    expect(prove(link).status).toBe(0)
    restored(dir)
  })

  // git status shows nothing of an ignored folder, and nothing of it could be taken back.
  it('deletes nothing in a folder that is not the top of a checkout: an ignored one inside a repo', () => {
    const dir = scratch()
    const inside = join(dir, 'node_modules', 'export')
    write(inside, { 'src/only.ts': 'only copy\n', 'tests/only.test.ts': 'only copy\n' })
    const got = prove(inside)
    expect(got.status).toBe(1)
    expect(got.err).toContain('is not the top of a checkout')
    expect(got.calls).toEqual([])
    expect(snapshot(inside, 'src')).toEqual({ 'src/only.ts': 'only copy\n' })
    expect(snapshot(inside, 'tests')).toEqual({ 'tests/only.test.ts': 'only copy\n' })
  })

  it('refuses a folder inside the checkout too', () => {
    const got = prove(join(scratch(), 'tests'))
    expect([got.status, got.calls]).toEqual([1, []])
    expect(got.err).toContain('is not the top of a checkout')
  })

  // With GIT_DIR set (as in a git hook) git takes every folder for the top of its work tree.
  it('asks git about the folder itself, whatever GIT_DIR says', () => {
    const dir = scratch()
    const copy = temp()
    for (const name of ['src', 'tests', 'README.md', '.gitignore']) cpSync(join(dir, name), join(copy, name), { recursive: true })
    write(copy, { 'src/node_modules/keep.txt': 'only copy\n' })
    const got = prove(copy, PLAN, 'refs/remotes/origin/main', { GIT_DIR: join(dir, '.git') })
    expect([got.status, got.calls]).toEqual([1, []])
    expect(existsSync(join(copy, 'src/node_modules/keep.txt'))).toBe(true)
  })

  // The other three of the dropped variables: each alone would make git answer for another place or another index.
  it.each(['GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE'])('asks git about the checkout, whatever %s says', (name) => {
    const dir = scratch()
    const elsewhere = temp()
    const value = name === 'GIT_INDEX_FILE' ? join(elsewhere, 'index') : elsewhere
    const got = prove(dir, PLAN, 'refs/remotes/origin/main', { [name]: value })
    expect([got.status, got.err.includes('fix-gates:'), got.calls.length]).toEqual([0, false, 3])
    expect(readdirSync(elsewhere)).toEqual([])
    restored(dir)
  })

  it('leaves an edit outside src/ and tests/ as it was, staged and not', () => {
    const dir = scratch()
    write(dir, { 'README.md': 'staged\n' })
    git(dir, 'add', 'README.md')
    write(dir, { 'README.md': 'not staged\n' })
    expect(prove(dir).status).toBe(0)
    expect(git(dir, 'show', ':README.md')).toBe('staged')
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toBe('not staged\n')
    expect(git(dir, 'status', '--porcelain')).toBe('MM README.md')
  })

  // The sentence in the script's header. A signal that cannot be caught, which Windows does not have; the job runs on a Mac.
  it.skipIf(process.platform === 'win32').each([
    ['red', [{ report: null, killScript: true }]],
    ['old', [{ report: RED }, { report: GREEN }, { report: null, killScript: true }]]
  ] as [string, Turn[]][])('a run killed during the %s run leaves a checkout that the command in the header repairs', (_, plan) => {
    const dir = scratch()
    const got = prove(dir, plan)
    expect(got.status).toBeNull()
    // The killed script could not remove its folder of reports: it goes with the folders of these tests.
    const reports = dirname(got.calls.at(-1)!.args.at(-1)!.slice('--outputFile='.length))
    expect(basename(reports)).toMatch(/^fix-gates-(?!test-)/)
    made.push(reports)
    expect(git(dir, 'status', '--porcelain')).not.toBe('')
    const header = readFileSync(SCRIPT, 'utf8').split('\nimport ')[0]!
    const repair = /`git (checkout [^`]+)`/.exec(header)?.[1]
    expect(repair).toBeDefined()
    git(dir, ...repair!.split(' '))
    restored(dir)
  })

  it('exits 1 with a line when git cannot answer', () => {
    const { status, err } = prove(scratch(), PLAN, 'refs/remotes/origin/nothing')
    expect(status).toBe(1)
    expect(err).toContain('fix-gates:')
  })

  it.each([
    [[]],
    [['judge']],
    [['judge', '--dir', '.', '--base-ref', 'main']],
    [['prove']],
    [['prove', '--dir', '.']],
    [['prove', '--base-ref', 'refs/remotes/origin/main']],
    [['prove', '--dir', '.', '--base-ref', '-x']],
    [['prove', '--dir', '.', '--base-ref', 'main', '--more', 'x']],
    [['prove', '--dir', '.', '--base-ref']]
  ])('exits 64 on usage %j', (args) => {
    // Never in a real checkout: a script that took these would delete its src/ and tests/.
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: temp(), encoding: 'utf8', env: { ...process.env, FIX_GATES_NPM: 'none-such' } })
    expect(r.status).toBe(64)
    expect(r.stderr).toContain('usage:')
  })

  it('loads without an installed package: the gate checkout has none', () => {
    const sources = [readFileSync(SCRIPT, 'utf8'), readFileSync(join(root, 'scripts', 'lib', 'fixGates.mjs'), 'utf8')]
    for (const source of sources) {
      for (const [, from] of source.matchAll(/^import .* from '([^']+)'$/gm)) expect(from).toMatch(/^(node:|\.\/)/)
      expect(source).not.toMatch(/\brequire\(|\bimport\(/)
    }
  })
})

// ---------------------------------------------------------------- what a real vitest writes

/** Runs the repo's own vitest on a scratch folder, as `npm test` does, and reads its report and its exit code. */
function vitestRun(files: Record<string, string>): { report: VitestReport; status: number | null } {
  const dir = temp()
  write(dir, files)
  const out = join(dir, 'report.json')
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')))
  const r = spawnSync(process.execPath, [VITEST, 'run', '--root', dir, '--globals', '--reporter=json', `--outputFile=${out}`], { cwd: dir, encoding: 'utf8', env })
  return { report: JSON.parse(readFileSync(out, 'utf8')) as VitestReport, status: r.status }
}
const vitest = (files: Record<string, string>): VitestReport => vitestRun(files).report
const shape = (got: VitestReport) => got.testResults.map((r) => [r.status, r.assertionResults.map((a) => [a.fullName, a.status])])

describe('the facts the proof reads from vitest', () => {
  const passing = "it('works', () => {})\n"

  it('a file that does not load is failed and has no test', () => {
    const got = vitest({ 'tests/a.test.ts': "import '../src/nowhere'\nit('works', () => {})\n" })
    expect(got.testResults.map((r) => [r.status, r.assertionResults])).toEqual([['failed', []]])
    expect(oldProof(got, got).reason).toContain('does not load')
    expect(redProof(got, vitest({ 'tests/a.test.ts': passing })).ok).toBe(false)
  })

  it('a failed hook leaves the file failed without a failed test, and the tests of its suite skipped', () => {
    const got = vitest({ 'tests/a.test.ts': "describe('s', () => {\n  beforeAll(() => { throw new Error('x') })\n  it('works', () => {})\n})\n" })
    expect(got.testResults.map((r) => [r.status, r.assertionResults.map((a) => [a.fullName, a.status])])).toEqual([['failed', [['s works', 'skipped']]]])
    expect(oldProof(got, got).reason).toContain('does not load')
  })

  it('writes passed, failed, skipped and todo, and the full name with the suites', () => {
    const got = vitest({ 'tests/a.test.ts': "describe('s', () => {\n  it('p', () => {})\n  it('f', () => { throw new Error('x') })\n  it.skip('k', () => {})\n  it.todo('t')\n})\n" })
    expect(got.testResults[0]!.assertionResults.map((a) => [a.fullName, a.status])).toEqual([['s p', 'passed'], ['s f', 'failed'], ['s k', 'skipped'], ['s t', 'todo']])
  })

  // A dead worker and a lost rejection, as vitest 5.1.0 reports them. Killed by a signal: Windows has none, and the job runs on a Mac.
  it.skipIf(process.platform === 'win32')('a worker that dies leaves its file passed: the tests pending, or none when it died loading', () => {
    const during = vitestRun({ 'tests/a.test.ts': "it('one', () => {})\nit('two', () => { process.kill(process.pid, 'SIGKILL') })\n" })
    expect(shape(during.report)).toEqual([['passed', [['one', 'pending'], ['two', 'pending']]]])
    expect(during.status).toBe(1)
    const loading = vitestRun({ 'tests/a.test.ts': "process.kill(process.pid, 'SIGKILL')\nit('one', () => {})\n" })
    expect(shape(loading.report)).toEqual([['passed', []]])
    for (const got of [during, loading]) expect(oldProof(got.report, got.report).reason).toContain('does not load')
  })

  it('an unhandled rejection leaves every test passed: only the exit code shows it', () => {
    const got = vitestRun({ 'tests/a.test.ts': "it('one', () => { void Promise.reject(new Error('lost')) })\nit('two', () => {})\n" })
    expect(shape(got.report)).toEqual([['passed', [['one', 'passed'], ['two', 'passed']]]])
    expect(got.status).toBe(1)
  })

  it('a test skipped on purpose is never pending, so a file of main that holds some still passes', () => {
    const got = vitestRun({
      'tests/a.test.ts': "it('runs', () => {})\nit.skip('skip', () => {})\nit.skipIf(true)('skipIf', () => {})\nit.runIf(false)('runIf', () => {})\nit.todo('todo')\nit('inside', (c) => { c.skip() })\ndescribe.skip('d', () => { it('in', () => {}) })\n",
      'tests/b.test.ts': "describe.skipIf(true)('all', () => { it('in', () => {}) })\n"
    })
    expect(got.report.testResults.flatMap((r) => r.assertionResults.map((a) => a.status)).sort()).toEqual(['passed', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'todo'])
    expect(got.status).toBe(0)
    expect(oldProof(got.report, got.report)).toEqual({ ok: true, reason: null, kept: 1 })
  })

  /** A real fix of \`double\` in a scratch repo, proven by the script with real vitest runs. */
  function realFix(fixed: string, tests: string) {
    const dir = temp()
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'core.autocrlf', 'false')
    const head = "import { double } from '../src/double'\nit('doubles one', () => expect(double(1)).toBe(2))\n"
    write(dir, {
      '.gitignore': 'node_modules/\n',
      'src/double.ts': 'export const double = (n: number): number => n + 1\n',
      'tests/double.test.ts': `${head}it('takes zero', () => { double(0) })\nit.skip('not yet', () => {})\nit.skipIf(true)('elsewhere', () => {})\n`
    })
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'base')
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    write(dir, { 'src/double.ts': fixed, 'tests/double.test.ts': `${head}it('doubles three', () => expect(double(3)).toBe(6))\n${tests}` })
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'fix')
    // `npm test -- <files> <options>` runs vitest with those files and options; here without the repo's config.
    const npm = join(temp(), 'npm.mjs')
    writeFileSync(
      npm,
      `import { spawnSync } from 'node:child_process'
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')))
process.exit(spawnSync(process.execPath, [${JSON.stringify(VITEST)}, 'run', '--globals', ...process.argv.slice(4)], { stdio: 'inherit', env }).status ?? 1)
`
    )
    const r = spawnSync(process.execPath, [SCRIPT, 'prove', '--dir', dir, '--base-ref', 'refs/remotes/origin/main'], { encoding: 'utf8', env: { ...process.env, FIX_GATES_NPM: npm } })
    expect(git(dir, 'status', '--porcelain')).toBe('')
    return [r.status, r.stdout]
  }
  const STILL = "it('takes zero', () => { double(0) })\nit.skip('not yet', () => {})\nit.skipIf(true)('elsewhere', () => {})\n"
  /** The PR's version keeps the names and no longer calls what the fix broke. */
  const GUTTED = "it('takes zero', () => {})\nit.skip('not yet', () => {})\nit.skipIf(true)('elsewhere', () => {})\n"

  it('proves a real fix end to end: a test that fails on the old src, passes on the new, and keeps the old ones', () => {
    expect(realFix('export const double = (n: number): number => n * 2\n', STILL)).toEqual([0, 'red-on-main: 1 tests fail without the fix and pass with it\n  doubles three\nold-tests: 2 tests of main still pass\n'])
  })

  it.skipIf(process.platform === 'win32')('refuses a real fix under which main\'s test kills its worker', () => {
    const fixed = "export const double = (n: number): number => { if (n === 0) process.kill(process.pid, 'SIGKILL'); return n * 2 }\n"
    expect(realFix(fixed, GUTTED)).toEqual([1, 'old-tests: tests/double.test.ts of main does not load with the fix\n'])
  })

  it('refuses a real fix that leaves a rejection unhandled in main\'s test', () => {
    const fixed = "export const double = (n: number): number => { if (n === 0) void Promise.reject(new Error('lost')); return n * 2 }\n"
    expect(realFix(fixed, GUTTED)).toEqual([1, "old-tests: the run of main's tests ended with exit 1\n"])
  })
})
