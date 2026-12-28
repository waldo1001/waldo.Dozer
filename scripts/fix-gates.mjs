#!/usr/bin/env node
// Slice 251b (decisions 2727, 2730): the proof of a fix, run by .github/workflows/fix-gates.yml with main's copy of this script on the PR's
// own head. The PR's new and changed tests fail on the src of the merge base and pass on the PR's, and main's own version of each changed test
// still passes on the PR's src, in a run that ends with exit 0. No library it loads needs an installed package. It runs on a Mac.
//
//   node gate/scripts/fix-gates.mjs prove --dir <checkout> --base-ref <ref>
//       exit 0 proven, 1 not proven (one line why), 2 a test run gave no report, 64 usage
//   env FIX_GATES_NPM   the npm binary (tests; a .mjs file runs through node)
//
// It deletes src/ and tests/ and takes them back from git, so --dir must be the top of a checkout without uncommitted changes there. A run
// that is killed leaves the merge base's src/ (or tests/) in it, staged; `git checkout --no-overlay HEAD -- src tests` repairs it.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { oldProof, redProof } from './lib/fixGates.mjs'

const USAGE = 'usage: fix-gates.mjs prove --dir <checkout> --base-ref <ref>'
const SHOWN = 10

class Exit extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function options([command, ...args]) {
  const flags = {}
  for (let i = 0; i < args.length; i += 2) {
    if (!['--dir', '--base-ref'].includes(args[i]) || args[i + 1] === undefined || args[i + 1].startsWith('-')) throw new Exit(64, USAGE)
    flags[args[i]] = args[i + 1]
  }
  if (command !== 'prove' || !flags['--dir'] || !flags['--base-ref']) throw new Exit(64, USAGE)
  return { dir: flags['--dir'], baseRef: flags['--base-ref'] }
}

/** @returns the lines to print and the exit code */
function prove({ dir, baseRef }) {
  // Vitest writes real paths, also when the folder was given through a link.
  const root = realpathSync.native(resolve(dir))
  // Git is asked about this folder: GIT_DIR and its kind (set in a git hook) would make any folder the top of another repo's work tree.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE'].includes(name)))
  const git = (args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  // In an ignored folder inside a repo git status shows nothing, and nothing that is deleted there comes back.
  const top = realpathSync.native(git(['rev-parse', '--show-toplevel']).trim())
  const spelled = (path) => (process.platform === 'win32' ? path.toLowerCase() : path)
  if (spelled(top) !== spelled(root)) throw new Exit(1, `${root} is not the top of a checkout (git gives ${top}); nothing was touched`)
  const uncommitted = git(['status', '--porcelain', '--untracked-files=all', '--', 'src', 'tests'])
  if (uncommitted) throw new Exit(1, `${root} has changes under src/ or tests/ that are not committed; it deletes those folders, so it needs a clean checkout`)
  const base = git(['merge-base', baseRef, 'HEAD']).trim()
  const changed = (filter) => git(['diff', '--name-only', '--no-renames', '-z', ...(filter ? [`--diff-filter=${filter}`] : []), base, 'HEAD']).split('\0').filter(Boolean)
  const isTest = (path) => path.startsWith('tests/') && path.endsWith('.test.ts')
  const tests = changed('AM').filter(isTest)
  const old = changed('M').filter(isTest)
  if (tests.length === 0) return { code: 1, lines: ['red-on-main: no test file is new or changed'] }
  if (!changed().some((path) => path.startsWith('src/'))) return { code: 1, lines: ['red-on-main: the PR changes no file under src/'] }

  /** The folder as `commit` has it: what was added since is gone too. */
  const take = (folder, commit) => {
    rmSync(join(root, folder), { recursive: true, force: true })
    if (git(['ls-tree', '--name-only', commit, '--', folder])) git(['checkout', '--quiet', commit, '--', folder])
  }
  const withFolderOf = (folder, commit, run) => {
    try {
      take(folder, commit)
      return run()
    } finally {
      // The index too: a file the PR deletes came back into it with the base, and taking HEAD leaves it there.
      git(['reset', '--quiet', 'HEAD', '--', folder])
      take(folder, 'HEAD')
    }
  }

  const reports = mkdtempSync(join(tmpdir(), 'fix-gates-'))
  const testRun = (name, files) => {
    const out = join(reports, `${name}.json`)
    const npm = process.env.FIX_GATES_NPM || 'npm'
    const args = ['test', '--', ...files, '--reporter=json', `--outputFile=${out}`]
    const script = /\.m?js$/.test(npm)
    // The run's output goes to stderr.
    const ended = spawnSync(script ? process.execPath : npm, script ? [npm, ...args] : args, { cwd: root, stdio: ['ignore', 2, 2] })
    let report
    try {
      report = JSON.parse(readFileSync(out, 'utf8'))
    } catch {
      report = null
    }
    if (!Array.isArray(report?.testResults)) throw new Exit(2, `the ${name} run gave no report`)
    for (const file of report.testResults) file.name = relative(root, file.name).split(sep).join('/')
    return { report, exit: ended.status ?? ended.signal }
  }

  try {
    // For these two the exit code says nothing (a failing test ends a run with 1, and a run that finds no test file does too).
    const red = withFolderOf('src', base, () => testRun('red', tests)).report
    const green = testRun('green', tests).report
    const before = old.length > 0 ? withFolderOf('tests', base, () => testRun('old', old)) : null

    const proof = redProof(red, green)
    if (!proof.ok) return { code: 1, lines: [proof.reason] }
    let kept = 'old-tests: no existing test file changed'
    if (before) {
      const found = oldProof(before.report, green)
      if (!found.ok) return { code: 1, lines: [found.reason] }
      // A file the run did not report did not load either: without it no test of it could be missed.
      const left = old.find((path) => !before.report.testResults.some((file) => file.name === path))
      if (left) return { code: 1, lines: [`old-tests: ${left} of main does not load with the fix`] }
      // All of main's tests must pass, and an error that no test caught (a rejection in the PR's src) shows in the exit code alone.
      if (before.exit !== 0) return { code: 1, lines: [`old-tests: the run of main's tests ended with exit ${before.exit}`] }
      kept = `old-tests: ${found.kept} tests of main still pass`
    }
    return { code: 0, lines: [`red-on-main: ${proof.proven.length} tests fail without the fix and pass with it`, ...proof.proven.slice(0, SHOWN).map((name) => `  ${name}`), kept] }
  } finally {
    rmSync(reports, { recursive: true, force: true })
  }
}

try {
  const { code, lines } = prove(options(process.argv.slice(2)))
  console.log(lines.join('\n'))
  process.exitCode = code
} catch (error) {
  const code = error instanceof Exit ? error.code : 1
  // A run without a report is one of the answers, like the lines above; the rest is a failure of the script itself.
  if (code === 2) console.log(`fix-gates: ${error.message}`)
  else console.error(`fix-gates: ${error instanceof Exit ? error.message : error.stderr || error.message}`)
  process.exitCode = code
}
