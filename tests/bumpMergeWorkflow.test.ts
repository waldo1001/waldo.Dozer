import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 228: the invariants of the merge workflow, read from the YAML text (the `yaml` package is not a dependency).
const path = resolve(__dirname, '../.github/workflows/bump-merge.yml')
const text = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
const job = (name: string): string => new RegExp(`\\n {2}${name}:\\n((?: {4}.*\\n|\\n)*)`).exec(code)?.[1] ?? ''

describe('bump-merge.yml', () => {
  it('is started by hand with a PR number, one at a time, with no permissions of its own', () => {
    expect(code).toMatch(/\non:\n {2}workflow_dispatch:\n {4}inputs:\n {6}pr:\n/)
    expect(code).toContain('type: number')
    expect(code).toContain('\nconcurrency: bump-merge\n')
    expect(code).toContain('\npermissions: {}\n')
    expect(code).not.toContain('self-hosted')
    for (const use of code.match(/\buses: .*/g) ?? []) expect(use).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40}/)
    // No expression is pasted into a script.
    expect(code).not.toMatch(/run: .*\$\{\{/)
  })

  it('judges with read permissions and no secret', () => {
    const v = job('verdict')
    expect(v).toContain('runs-on: ubuntu-latest')
    expect(v).toContain('permissions:\n      contents: read\n      pull-requests: read\n      actions: read\n      statuses: read\n')
    expect(v).toContain('node scripts/bump-merge.mjs verdict --pr "$PR"')
    expect(v).not.toContain('secrets.')
    expect(v).not.toContain('environment:')
  })

  it('merges only in the protected environment, pinned to the judged commit', () => {
    const m = job('merge')
    expect(m).toContain('needs: verdict')
    expect(m).toContain("if: needs.verdict.outputs.ok == 'true'")
    expect(m).toContain('environment: dozer-app')
    expect(m).toContain('runs-on: ubuntu-latest')
    expect(m).toContain('permissions: {}')
    expect(m).toContain('gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --match-head-commit "$SHA"')
    expect(m).toContain('gh pr ready "$PR"')
    for (const flag of ['--admin', '--auto', '--delete-branch']) expect(code).not.toContain(flag)
    // The key meets no installed package, and the token is masked and used only as GH_TOKEN.
    expect(m).not.toContain('npm ')
    expect(m).not.toContain('github.token')
    expect(code.match(/secrets\.\w+/g)).toEqual(['secrets.DOZER_APP_ID', 'secrets.DOZER_APP_PRIVATE_KEY'])
    expect(m).toContain('GH_TOKEN: ${{ steps.token.outputs.token }}')
  })

  it('merges with the judged title and revokes the token whatever happened', () => {
    const m = job('merge')
    expect(m).toContain('TITLE: ${{ needs.verdict.outputs.title }}')
    expect(m).not.toContain('--json title')
    const revoke = m.slice(m.indexOf('- name: Revoke'))
    expect(revoke).toContain("if: always() && steps.token.outputs.token != ''")
    expect(revoke).toContain('gh api -X DELETE installation/token')
    expect(m.indexOf('- name: Revoke')).toBeGreaterThan(m.indexOf('gh pr merge'))
  })

  it('reports a gate that does not hold, with the job token', () => {
    const r = job('report')
    expect(r).toContain('needs: [verdict]')
    expect(r).toContain("if: always() && needs.verdict.outputs.ok != 'true'")
    expect(r).toContain('permissions:\n      pull-requests: write\n')
    expect(r).toContain('node scripts/bump-merge.mjs report --pr "$PR" --sha "$SHA"')
    expect(r).not.toContain('environment:')
  })
})
