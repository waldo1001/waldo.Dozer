import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 224: the invariants of the bump gate workflow, read from the YAML text (the `yaml` package is not a dependency).
const path = resolve(__dirname, '../.github/workflows/bump-gates.yml')
const text = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')

describe('bump-gates.yml', () => {
  it('runs on pull requests to main only, with read-only permissions', () => {
    expect(code).toMatch(/\non:\n {2}pull_request:\n {4}branches: \[main\]\n/)
    expect(code).not.toContain('pull_request_target')
    expect(code).toMatch(/\npermissions:\n {2}contents: read\n/)
  })

  it('has the job bump-probes for Claude bump branches of this repo only, on the hosted macos-26', () => {
    expect(code).toMatch(/\n {2}bump-probes:\n/)
    expect(code).toContain("if: startsWith(github.head_ref, 'agents/claude-') && github.event.pull_request.head.repo.full_name == github.repository")
    expect(code).toContain('runs-on: macos-26\n')
    expect(code).not.toContain('self-hosted')
    expect(code).toContain('timeout-minutes: 40')
  })

  // The full name of main (decision 2694): a full checkout brings the tags, and a tag named origin/main would win over the short one.
  it('checks out the PR head, runs the probes against main and compares them', () => {
    expect(code).toContain('ref: ${{ github.event.pull_request.head.sha }}')
    expect(code).toContain('persist-credentials: false')
    expect(code).toContain('node scripts/bump-probes.mjs run --base-ref refs/remotes/origin/main --out "$RUNNER_TEMP/probes"')
    expect(code).toContain('node scripts/bump-probes.mjs compare "$RUNNER_TEMP/probes"')
    for (const use of code.match(/uses: .*/g) ?? []) expect(use).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40}/)
  })

  it('has the job bump-mock-turn for the same branches, on the hosted macos-26', () => {
    const job = code.slice(code.indexOf('\n  bump-mock-turn:\n') + 1)
    expect(code).toMatch(/\n {2}bump-mock-turn:\n/)
    expect(job).toContain("if: startsWith(github.head_ref, 'agents/claude-') && github.event.pull_request.head.repo.full_name == github.repository")
    expect(job).toContain('runs-on: macos-26\n')
    expect(job).toContain('timeout-minutes: 45')
    expect(job).toContain('ref: ${{ github.event.pull_request.head.sha }}')
    expect(job).toContain('persist-credentials: false')
    expect(job).toContain('- run: npm ci\n')
    expect(job).toContain('scripts/build-app-copy.sh --adhoc')
    expect(job).toContain('node scripts/mock-turn.mjs --app "$(ls -d builds/*/mac*/Dozer.app | head -1)"')
    for (const use of job.match(/uses: .*/g) ?? []) expect(use).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40}/)
  })

  // Slice 227 (decisions 2605, 2614, 2615): the Codex protocol pin and the no-login probes, on the PR head.
  const job = (name: string): string => {
    const from = code.indexOf(`\n  ${name}:\n`)
    if (from < 0) return ''
    const rest = code.slice(from + 1)
    const next = rest.slice(1).search(/\n {2}[\w-]+:\n/)
    return next < 0 ? rest : rest.slice(0, next + 1)
  }

  it.each([
    ['bump-codex-protocol', 'agents/codex-'],
    ['bump-codex-probe', 'agents/codex-'],
    ['bump-copilot-probe', 'agents/copilot-']
  ])('has the job %s for %s branches of this repo, on the hosted macos-26, on the PR head', (name, prefix) => {
    const text227 = job(name)
    expect(text227).toContain(`if: startsWith(github.head_ref, '${prefix}') && github.event.pull_request.head.repo.full_name == github.repository`)
    expect(text227).toContain('runs-on: macos-26\n')
    expect(text227).toContain('timeout-minutes: 20')
    expect(text227).toContain('ref: ${{ github.event.pull_request.head.sha }}')
    expect(text227).toContain('persist-credentials: false')
    expect(text227).toContain('- run: npm ci\n')
    expect(text227).not.toContain('secrets.')
    for (const use of text227.match(/uses: .*/g) ?? []) expect(use).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40}/)
  })

  it('runs the protocol check and the probes in default mode on a scratch folder, as agents-bump.yml does', () => {
    expect(job('bump-codex-protocol')).toContain('node scripts/codex-protocol.mjs check')
    const bump = readFileSync(resolve(__dirname, '../.github/workflows/agents-bump.yml'), 'utf8').replace(/\r\n/g, '\n')
    for (const [name, agent] of [['bump-codex-probe', 'codex'], ['bump-copilot-probe', 'copilot']] as const) {
      const lines = bump.slice(bump.indexOf(`            ${agent})\n`)).split(';;')[0]!.split('\n').slice(1).map((l) => l.trim()).filter(Boolean)
      expect(lines).toHaveLength(2)
      for (const line of lines) expect(job(name)).toContain(line)
      expect(job(name)).toContain('S=$(mktemp -d)')
      expect(job(name)).not.toContain('--live')
    }
  })

  it('uses no secret and no token', () => {
    expect(code).toContain('bump-probes')
    expect(text).not.toContain('secrets.')
    expect(text).not.toContain('github.token')
    expect(text).not.toContain('GH_TOKEN')
  })
})
