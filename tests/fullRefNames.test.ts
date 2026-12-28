import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decision 2694: git resolves a short name as a tag before it looks at a branch, so a tag called `origin/main` would be read instead of the branch.
// Every git command in the scripts and the workflows therefore names a branch of origin in full (`refs/remotes/origin/main`). This reads their
// text. A comment, and a message for a person (it has spaces around the name), may say `origin/main`.
const root = resolve(__dirname, '..')

/** `origin/<name>` that is not the end of a longer path such as `refs/remotes/origin/<name>`. */
const SHORT = /(?<![\w./-])origin\/(?!\*)/
const COMMENT = /^\s*(?:\/\/|\/\*|\*|#)/

/** A quoted text without spaces is an argument of a command: `'origin/main'`, `` `origin/slice-claims:${PATH}` ``, `'origin/main..HEAD'`. */
function inScript(line: string): boolean {
  const code = line.replace(/\s\/\/ .*$/, '').replace(/\$\{[^{}]*\}/g, '$')
  return [...code.matchAll(/(['"`])([^\s'"`]*)\1/g)].some(([, , text]) => SHORT.test(text ?? ''))
}

/** In shell a word of a command that is not only printed. */
function inShell(line: string): boolean {
  const code = line.replace(/\s#\s.*$/, '')
  return code.split(/&&|\|\||[;|]/).some((command) => /\b(?:git|node)\s/.test(command) && !/^\s*(?:run:\s*)?(?:echo|printf)\s/.test(command) && SHORT.test(command))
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
    ['a.sh', 'BASE=$(git merge-base origin/main HEAD)'],
    ['a.yml', '        run: node scripts/bump-probes.mjs run --base-ref origin/main --out "$RUNNER_TEMP/probes"'],
    ['a.yml', "          git log 'origin/main'..HEAD # what is new"]
  ])('the check finds it in %s: %s', (file, line) => {
    expect(shortNames(file, line)).toEqual([1])
  })

  it.each([
    ['a.mjs', "git(['rev-parse', 'refs/remotes/origin/main'])"],
    ['a.mjs', "git(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main'])"],
    ['a.mjs', "if (!main.ok) return fail('origin/main not found')"],
    ['a.mjs', 'fail(`git archive origin/main docs/slices failed: ${why}`)'],
    ['a.mjs', "  // the short name 'origin/main' is not enough"],
    ['a.mjs', " * Makes the checkout: `sha` (or `origin/main`)."],
    ['a.mjs', "const MAIN = 'refs/remotes/origin/main' // not 'origin/main'"],
    ['a.sh', 'echo "run git merge origin/main first"'],
    ['a.yml', '      # git show origin/main:VERSION'],
    ['a.yml', '      - name: Compare with origin/main']
  ])('the check leaves it alone in %s: %s', (file, line) => {
    expect(shortNames(file, line)).toEqual([])
  })
})
