import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decision 2694: git resolves a short name as a tag before it looks at a branch, so a tag called `origin/main` would be read instead of the branch,
// and `git fetch origin main` would take a tag called `main`. The scripts and the workflows therefore name a branch of origin in full:
// `refs/remotes/origin/main`, and `+refs/heads/main:refs/remotes/origin/main` as the source of a fetch.
// This reads their text, one line at a time. A comment, and a message for a person, may say `origin/main`. It does not see:
// - a name built from a variable or from pieces: `'origin/' + branch`, `BASE=origin/main` and later `git diff "$BASE"`, `['fetch', 'origin', branch]`;
// - a command spread over lines: in shell the name on another line than `git`, in a script the parts of a fetch on lines of their own;
// - a command string that is not given straight to `exec`, `execSync` or `sh -c`;
// - another short name than these two: `git push origin main`, `git rev-parse main`;
// - files outside scripts/ and .github/ (skills, agent files, src/), and files there that are not a script or YAML.
const root = resolve(__dirname, '..')

/** `origin/<name>` that is not the end of a longer path such as `refs/remotes/origin/<name>`. The bare prefix `origin/` is no name. */
const SHORT = /(?<![\w./-])origin\/(?=[\w$"'])/
/** The source of a fetch by a branch's short name. An option, a variable, `refs/...`, HEAD and `pull/<n>/head` (git finds `refs/pull/` before a tag) are none. */
const SHORT_SOURCE = /^\+?(?!(?:refs|pull)\/|HEAD\b)[a-z_][\w./-]*(?::|$)/i
const COMMENT = /^\s*(?:\/\/|\/\*|\*|#)/
const PRINTED = /^\s*(?:(?:-|run:|then|else|do|!|[{(]|>&2)\s*)*(?:echo|printf)\s/

/** The words of one command: does it fetch from origin, with a short name after `origin`? */
function fetchesShort(words: string[]): boolean {
  const fetch = words.findIndex((word) => word === 'fetch' || word === 'pull')
  const origin = words.indexOf('origin', fetch)
  return fetch !== -1 && origin !== -1 && words.slice(origin + 1).some((word) => SHORT_SOURCE.test(word))
}

/** A quoted text without spaces is an argument of a command: `'origin/main'`, `` `origin/slice-claims:${PATH}` ``, `'origin/main..HEAD'`. */
const quoted = (code: string): string[] => [...code.matchAll(/(['"`])([^\s'"`]*)\1/g)].map(([, , text]) => text ?? '')

function inScript(line: string): boolean {
  const code = line
    .replace(/\s\/\/ .*$/, '')
    .replace(/\$\{[^{}]*\}/g, '$')
    .replace(/[=!]==?\s*(['"`])[^'"`]*\1/g, '') // compared with what git printed, not given to git
  const commands = [...code.matchAll(/(?:\bexec(?:Sync)?\(|(['"`])-c\1,)\s*(['"`])(.*?)\2/g)].map(([, , , text]) => text ?? '')
  return quoted(code).some((text) => SHORT.test(text)) || code.split(/[\])]/).some((part) => fetchesShort(quoted(part))) || commands.some(inShell)
}

/** In shell a word of a command that is not only printed. */
function inShell(line: string): boolean {
  if (/^\s*(?:-\s*)?(?:name|description):/.test(line)) return false
  const code = line.replace(/\s#\s.*$/, '').replace(/\s[=!]?=\s+\S+/g, '')
  return code.split(/&&|\|\||[;|]/).some((command) => {
    if (!/\b(?:git|node)\s/.test(command) || (PRINTED.test(command) && !/\$\(git\s/.test(command))) return false
    return SHORT.test(command) || fetchesShort(command.replace(/['")]/g, '').split(/\s+/))
  })
}

/** The numbers of the lines of a file that give a git command a short name. */
function shortNames(file: string, text: string): number[] {
  const found = /\.(?:sh|ya?ml)$/.test(file) ? inShell : inScript
  return text.split('\n').flatMap((line, i) => (!COMMENT.test(line) && found(line) ? [i + 1] : []))
}

const files = ['scripts', '.github'].flatMap((folder) =>
  readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
    .map((name) => join(folder, name).replaceAll('\\', '/'))
    .filter((name) => /\.(?:[cm]?js|[cm]?ts|sh|ya?ml)$/.test(name))
)

describe('branches of origin in the scripts and workflows', () => {
  it('are named in full in every git command', () => {
    expect(files).toContain('scripts/github-watch.mjs')
    expect(files).toContain('.github/workflows/bump-gates.yml')
    expect(files.flatMap((file) => shortNames(file, readFileSync(join(root, file), 'utf8')).map((line) => `${file}:${line}`))).toEqual([])
  })

  it.each([
    ['a.mjs', "git(['rev-parse', 'origin/main'])"],
    ['a.mjs', "git(['rev-list', `${from}..${head}`, '^origin/main'])"],
    ['a.mjs', "git(['log', 'origin/main..HEAD'])"],
    ['a.mjs', 'gitIn(root, undefined, "show", `origin/slice-claims:${CLAIMS_PATH}`)'],
    ['a.ts', "run('git', ['show', `origin/${branch}`])"],
    ['a.mjs', "run('node', ['x.mjs', '--base-ref=origin/main'])"],
    ['a.mjs', "const MAIN = 'origin/main'"],
    ['a.mjs', "execSync('git rev-parse origin/main')"],
    ['a.mjs', "spawnSync('sh', ['-c', 'cd x && git fetch origin main'])"],
    ['a.mjs', "git(['fetch', '--quiet', 'origin', 'main'])"],
    ['a.mjs', "runOrThrow('git', [...SAFE_GIT, 'fetch', 'origin', 'main', `+refs/pull/${number}/head:${ref}`])"],
    ['a.mjs', "gitIn(root, undefined, 'fetch', 'origin', `pull/${number}/head`, '+main:refs/remotes/origin/main')"],
    ['a.sh', 'BASE=$(git merge-base origin/main HEAD)'],
    ['a.sh', 'if git -C "$ROOT" fetch -q origin main; then'],
    ['a.sh', 'git pull origin "main" 2>&1'],
    ['a.yml', '        run: node scripts/bump-probes.mjs run --base-ref origin/main --out "$RUNNER_TEMP/probes"'],
    ['a.yml', "          git log 'origin/main'..HEAD # what is new"],
    ['a.yml', '          echo "main=$(git rev-parse origin/main)" >> "$GITHUB_OUTPUT"'],
    ['a.yml', '      - run: git fetch origin slice-claims']
  ])('the check finds it in %s: %s', (file, line) => {
    expect(shortNames(file, line)).toEqual([1])
  })

  it.each([
    ['a.mjs', "git(['rev-parse', 'refs/remotes/origin/main'])"],
    ['a.mjs', "git(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main'])"],
    ['a.mjs', "git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`, `pull/${number}/head`], { encoding: 'utf8' })"],
    ['a.mjs', "if (!gitIn(repoDir, undefined, 'fetch', 'origin').ok) return fail('offline')"],
    ['a.mjs', "if (!main.ok) return fail('origin/main not found')"],
    ['a.mjs', 'fail(`git archive origin/main docs/slices failed: ${why}`)'],
    ['a.mjs', "fail('no main; run git fetch origin main first')"],
    ['a.mjs', "  // the short name 'origin/main' is not enough"],
    ['a.mjs', " * Makes the checkout: `sha` (or `origin/main`)."],
    ['a.mjs', "const MAIN = 'refs/remotes/origin/main' // not 'origin/main'"],
    ['a.mjs', "if (branch.startsWith('origin/')) branch = branch.replace('origin/', '')"],
    ['a.mjs', "if (git(['rev-parse', '--abbrev-ref', '@{u}']).trim() !== 'origin/main') return"],
    ['a.sh', 'echo "run git merge origin/main first"'],
    ['a.sh', 'if ! ok; then echo "run git fetch origin main first"; exit 1; fi'],
    ['a.sh', 'ok || { echo "run git merge origin/main first" >&2; exit 1; }'],
    ['a.sh', '>&2 echo "run git merge origin/main first"'],
    ['a.sh', 'if [ "$(git rev-parse --abbrev-ref @{u})" = "origin/main" ]; then'],
    ['a.sh', 'git fetch --quiet --tags origin --depth 1 "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" 2>&1'],
    ['a.yml', '      # git show origin/main:VERSION'],
    ['a.yml', '      - name: Run git merge origin/main'],
    ['a.yml', 'description: What git fetch origin main brings']
  ])('the check leaves it alone in %s: %s', (file, line) => {
    expect(shortNames(file, line)).toEqual([])
  })
})
