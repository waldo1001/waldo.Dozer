import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 230a: the invariants of the release workflow, read from the YAML text (the `yaml` package is not a dependency).
const path = resolve(__dirname, '../.github/workflows/operator-release.yml')
const text = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
const job = (name: string): string => new RegExp(`\\n {2}${name}:\\n((?: {4}.*\\n|\\n)*(?: {4}.*)?)`).exec(code)?.[1] ?? ''
const order = (haystack: string, needles: string[]): number[] => needles.map((n) => haystack.indexOf(n))

describe('operator-release.yml', () => {
  it('is started by hand without inputs, one at a time, with no permissions of its own, on hosted runners', () => {
    expect(code).toMatch(/\non:\n {2}workflow_dispatch:\n\n/)
    expect(code).not.toContain('inputs')
    expect(code).toContain('\nconcurrency: operator-release\n')
    expect(code).toContain('\npermissions: {}\n')
    expect(code).not.toContain('self-hosted')
    expect(code.match(/runs-on: .*/g)).toEqual(['runs-on: ubuntu-latest', 'runs-on: ubuntu-latest'])
    for (const use of code.match(/\buses: .*/g) ?? []) expect(use).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40}/)
    // No expression is pasted into a script.
    expect(code).not.toMatch(/run: .*\$\{\{/)
  })

  it('checks with read permissions and no secret', () => {
    const c = job('check')
    // issues: read is for the open issues of decision 2754.
    expect(c).toContain('permissions:\n      contents: read\n      issues: read\n      pull-requests: read\n')
    expect(c).not.toContain('write')
    expect(c).not.toContain('secrets.')
    expect(c).not.toContain('environment:')
    expect(c).toContain('fetch-depth: 0')
    expect(c).toContain('DOZER_APP_SLUG: ${{ vars.DOZER_APP_SLUG }}')
    expect(c).toContain('node scripts/operator-release.mjs check')
  })

  it('releases only in the protected environment, pinned to the built commit', () => {
    const r = job('release')
    expect(r).toContain('needs: check')
    expect(r).toContain('environment: dozer-app')
    expect(r).toContain('gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --match-head-commit "$SHA"')
    for (const flag of ['--admin', '--auto', '--force']) expect(code).not.toContain(flag)
    // The job token only reads; every write uses a token of the App.
    expect(r).toContain('permissions:\n      contents: read\n      pull-requests: read\n      actions: read\n')
    expect(r).not.toContain('npm ')
  })

  it('waits for ci-mac, gates, merges, waits for main and tags, in this order', () => {
    const at = order(job('release'), ['operator-release.mjs prepare', 'operator-release.mjs wait-head', 'operator-release.mjs gate', 'gh pr merge', 'operator-release.mjs wait-main', 'operator-release.mjs tag'])
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('waits for the run of the PR it opened', () => {
    expect(job('release')).toContain('operator-release.mjs wait-head --sha "$SHA" --version "$VERSION" --pr "$PR"')
  })

  it('mints a fresh App token before each write, since one lives an hour and the waits take longer, and revokes each', () => {
    const r = job('release')
    expect(r.match(/bump-merge\.mjs token/g)).toHaveLength(3)
    expect(r.match(/gh api -X DELETE installation\/token/g)).toHaveLength(3)
    expect(r.match(/if: always\(\) && steps\.[\w-]+\.outputs\.token != ''/g)).toHaveLength(3)
    expect([...new Set(code.match(/secrets\.\w+/g))]).toEqual(['secrets.DOZER_APP_ID', 'secrets.DOZER_APP_PRIVATE_KEY'])
    const timeout = Number(/timeout-minutes: (\d+)/.exec(r)?.[1])
    expect(timeout).toBeGreaterThan(90)
  })
})

/**
 * Lines whose plain (unquoted, non-block) value holds ": ", which GitHub's YAML parser refuses ("workflow file issue") while a
 * text check of the file sees nothing wrong. The bodies of block scalars are free text and are skipped.
 */
function colonInPlainScalar(source: string): number[] {
  const bad: number[] = []
  let block: number | null = null
  source.split('\n').forEach((line, i) => {
    const indent = line.length - line.trimStart().length
    if (block !== null && (line.trim() === '' || indent > block)) return
    block = null
    const m = /^(\s*(?:- )?)[\w.-]+:\s+(.*)$/.exec(line)
    if (!m) return
    const value = m[2] ?? ''
    if (/^[|>]/.test(value)) block = (m[1] ?? '').length
    else if (!/^["'#{[]/.test(value) && /:(\s|$)/.test(value.replace(/\s#.*$/, ''))) bad.push(i + 1)
  })
  return bad
}

describe('the workflow files', () => {
  const folder = resolve(__dirname, '../.github/workflows')

  it('finds a colon in a plain value, not in a block, a quoted value or a comment', () => {
    expect(colonInPlainScalar('  run: a || echo "x: y"\n  - name: one: two\n')).toEqual([1, 2])
    expect(colonInPlainScalar('  run: |\n    echo "x: y"\n\n    a: b\n  name: "a: b"\n  uses: a@b # v1: x\n')).toEqual([])
  })

  it.each(readdirSync(folder).filter((f) => f.endsWith('.yml')))('%s has none, so GitHub can read it', (file) => {
    expect(colonInPlainScalar(readFileSync(resolve(folder, file), 'utf8').replace(/\r\n/g, '\n'))).toEqual([])
  })
})
