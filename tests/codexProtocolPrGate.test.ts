import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 236 (decisions 2654, 2655): the Codex protocol check on a PR that is not a bump. The workflow and the two skills are read as
// text (the `yaml` package is not a dependency).
const read = (path: string): string => {
  const file = resolve(__dirname, '..', path)
  return existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : ''
}
const code = read('.github/workflows/bump-gates.yml').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')

// The `job` helper of tests/bumpGatesWorkflow.test.ts.
const job = (name: string): string => {
  const from = code.indexOf(`\n  ${name}:\n`)
  if (from < 0) return ''
  const rest = code.slice(from + 1)
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}
const steps = (text: string): string[] => text.split(/\n(?= {6}- )/).slice(1)
const filesStep = (): string => steps(job('codex-protocol')).find((s) => s.includes('id: files')) ?? ''
const uses = (text: string): string[] => text.match(/uses: .*/g) ?? []
const runScripts = (text: string): string[] => {
  const lines = text.split('\n')
  return lines.flatMap((line, i) => {
    const match = /^( *(?:- )?)run: (.*)$/.exec(line)
    if (!match) return []
    if (match[2] !== '|') return [match[2]!]
    const body = lines.slice(i + 1)
    const end = body.findIndex((l) => l.trim() !== '' && l.search(/\S/) <= match[1]!.length)
    return [body.slice(0, end < 0 ? undefined : end).join('\n')]
  })
}

describe('the codex-protocol job of bump-gates.yml', () => {
  it('runs on every same-repo PR that is not a bump, on the hosted macos-26, and looks for the five Codex paths first', () => {
    const text = job('codex-protocol')
    expect(text).toContain('if: "!startsWith(github.head_ref, \'agents/\') && github.event.pull_request.head.repo.full_name == github.repository"')
    expect(text).toContain('runs-on: macos-26\n')
    expect(text).toContain('timeout-minutes: 20')
    expect(text).toContain('ref: ${{ github.event.pull_request.head.sha }}')
    expect(text).toContain('fetch-depth: 0')
    expect(text).toContain('persist-credentials: false')
    expect(uses(text)).toHaveLength(2)
    expect(uses(text)).toEqual(uses(job('bump-codex-protocol')))

    expect(steps(text)[0]).toContain('uses: actions/checkout@')
    expect(steps(text)[1]).toBe(filesStep())
    const files = filesStep()
    expect(files).toContain('BASE: ${{ github.event.pull_request.base.sha }}')
    expect(files).toContain('HEAD: ${{ github.event.pull_request.head.sha }}')
    expect(files).toContain('git diff --name-only --no-renames "$BASE...$HEAD"')
    expect(files).toContain('run=true')
    expect(files).toContain('$GITHUB_OUTPUT')
    expect(files).toContain('codex-protocol: no Codex file changed')
    for (const path of ['src/main/codex/', 'src/main/sessions/codex/', 'src/main/archive/codexReplay\\.ts$', 'docs/codex-protocol/', 'scripts/lib/codexProtocol\\.mjs$']) {
      expect(files).toContain(path)
    }
  })

  it('installs and runs the check only when one of those paths changed', () => {
    for (const needle of ['uses: actions/setup-node@', 'run: npm ci', 'run: node scripts/codex-protocol.mjs check']) {
      const step = steps(job('codex-protocol')).find((s) => s.includes(needle)) ?? ''
      expect(step, needle).toContain("if: steps.files.outputs.run == 'true'")
    }
  })

  it('holds no secret, no permissions of its own and no expression inside a script', () => {
    const text = job('codex-protocol')
    expect(text).not.toBe('')
    expect(text).not.toContain('secrets.')
    expect(text).not.toContain('permissions:')
    expect(runScripts(text).length).toBeGreaterThan(0)
    for (const script of runScripts(text)) expect(script).not.toContain('${{')
  })

  it('has a pattern that matches Codex code and the pin, and nothing beside them', () => {
    const source = /'(\^\([^'\n]+\))'/.exec(filesStep())?.[1]
    expect(source).toBeDefined()
    const pattern = new RegExp(source!)
    for (const path of ['src/main/sessions/codex/runner.ts', 'src/main/archive/codexReplay.ts', 'docs/codex-protocol/VERSION', 'src/main/codex/env.ts', 'scripts/lib/codexProtocol.mjs']) {
      expect(pattern.test(path), path).toBe(true)
    }
    for (const path of ['src/main/copilot/runtime.ts', 'src/main/archive/codexReplay.tsx']) expect(pattern.test(path), path).toBe(false)
  })
})

describe('the skills that land a PR', () => {
  it('wait for codex-protocol, and dozer-slice says how to pin again', () => {
    const slice = read('.claude/skills/dozer-slice/SKILL.md')
    expect(slice).toContain('codex-protocol')
    expect(slice).toContain('node scripts/codex-protocol.mjs pin')
    expect(slice).toContain('Codex protocol pin for <slice>')
    expect(slice).toContain('landing failed: codex-protocol on PR <url>')
    expect(read('.claude/skills/dev-loop/SKILL.md')).toContain('codex-protocol')
  })
})
