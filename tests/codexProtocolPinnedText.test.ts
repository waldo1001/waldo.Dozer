import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pinnedTextProblems, runCli } from '../scripts/lib/codexProtocol.mjs'
import { buildCodexEnv } from '../src/main/codex/env'

// Slice 241 (decisions 2668, 2669): `check` also proves the pinned .ts text. Only temp dirs and a fake binary; the real codex never runs here.

const tmp = (): string => mkdtempSync(join(tmpdir(), 'dozer-codex-pinned-text-test-'))
const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

const PATH = 'v2/ThreadStartParams.ts'
const params = (model: string): string => `export type ThreadStartParams = { model: ${model} };\n`
const TEXT = params('string')
const EDITED = `${TEXT}// edited by hand\n`

describe('codex protocol pin: the pinned text (slice 241)', () => {
  /** One file: what the pin holds, what files.sha256 was made from and what the binary generates now. */
  const problems = (pinned: string | undefined, hashed = TEXT): string[] =>
    pinnedTextProblems({ files: [PATH], pinnedTexts: { [PATH]: pinned }, pinnedHashes: { [PATH]: sha(hashed) }, generatedTexts: { [PATH]: TEXT } })

  it('finds no problem when text, hash and generated text agree', () => {
    expect(problems(TEXT)).toEqual([])
  })

  it('names both problems for a pinned text edited under an unchanged hash', () => {
    expect(problems(EDITED)).toEqual([`${PATH}: pinned text does not match files.sha256`, `${PATH}: pinned text differs from the generated text`])
  })

  it('names only the generated text when the pinned text and its hash were edited together', () => {
    expect(problems(EDITED, EDITED)).toEqual([`${PATH}: pinned text differs from the generated text`])
  })

  it('names a deleted pinned file as missing', () => {
    expect(problems(undefined)).toEqual([`${PATH}: missing in the pin`])
  })

  it('lists in path order and compares a file that left the scope with its hash only', () => {
    const found = pinnedTextProblems({
      files: ['b.ts', 'a.ts'],
      pinnedTexts: { 'a.ts': 'a', 'b.ts': 'b' },
      pinnedHashes: { 'a.ts': sha('other'), 'b.ts': sha('other') },
      generatedTexts: {}
    })
    expect(found).toEqual(['a.ts: pinned text does not match files.sha256', 'b.ts: pinned text does not match files.sha256'])
  })
})

/** thread/start -> ThreadStartParams and ThreadStartResponse. */
const tree = (model = 'string'): Record<string, string> => ({
  'ClientRequest.ts': `import type { ThreadStartParams } from "./v2/ThreadStartParams";\nexport type ClientRequest = { "method": "thread/start", id: RequestId, params: ThreadStartParams, };\n`,
  [PATH]: params(model),
  'v2/ThreadStartResponse.ts': 'export type ThreadStartResponse = {};\n'
})

/** The /bin/sh stand-in of tests/codexProtocol.test.ts for `codex app-server generate-ts --out <dir>`: copies `files` to $4. */
function fakeBinary(files: Record<string, string>): string {
  const root = tmp()
  const source = join(root, 'source')
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(source, name)), { recursive: true })
    writeFileSync(join(source, name), text)
  }
  const binary = join(root, 'codex')
  writeFileSync(binary, `#!/bin/sh\n[ "$1 $2 $3" = "app-server generate-ts --out" ] || exit 9\n/bin/cp -R "${source}/." "$4"\n`)
  chmodSync(binary, 0o755)
  return binary
}

function deps(files: Record<string, string>, pinDir: string): Parameters<typeof runCli>[1] & { out: string[] } {
  const out: string[] = []
  const sources = tmp()
  writeFileSync(join(sources, 'runner.ts'), "peer.request('thread/start', {})\n")
  return { binary: fakeBinary(files), pinDir, sourcePaths: [sources], version: '1.0.0', buildEnv: buildCodexEnv, log: (line: string) => out.push(line), out, env: {} }
}

/** A temp pin made by `pin` from the unchanged tree. */
function pinned(): string {
  const pinDir = tmp()
  expect(runCli(['pin'], deps(tree(), pinDir))).toBe(0)
  return pinDir
}

// Windows cannot run the /bin/sh fake binary.
describe.skipIf(process.platform === 'win32')('codex protocol check: the pinned text of a temp pin (POSIX fake binary)', () => {
  it('exits 1 and names a pinned file edited by hand under an unchanged hash', () => {
    const pinDir = pinned()
    writeFileSync(join(pinDir, PATH), EDITED)
    const d = deps(tree(), pinDir)
    expect(runCli(['check'], d)).toBe(1)
    const text = d.out.join('\n')
    expect(d.out[0]).toBe('codex-protocol: the protocol changed (1.0.0 -> 1.0.0)')
    expect(text).toContain('pinned text:')
    expect(text).toContain(`  - ${PATH}: pinned text does not match files.sha256`)
  })

  it('exits 0 on the pin as `pin` wrote it', () => {
    const d = deps(tree(), pinned())
    expect(runCli(['check'], d)).toBe(0)
    expect(d.out).toEqual(['codex-protocol: no change (1.0.0 -> 1.0.0)'])
  })

  it('exits 1 and names a pinned file that was deleted', () => {
    const pinDir = pinned()
    rmSync(join(pinDir, PATH))
    const d = deps(tree(), pinDir)
    expect(runCli(['check'], d)).toBe(1)
    expect(d.out.join('\n')).toContain(`pinned text:\n  - ${PATH}: missing in the pin`)
  })

  it('lists a changed file under changed and under pinned text, both before the diff, in the log and the step summary', () => {
    const summary = join(tmp(), 'summary.md')
    const d = { ...deps(tree('number'), pinned()), env: { GITHUB_STEP_SUMMARY: summary } }
    expect(runCli(['check'], d)).toBe(1)
    for (const text of [d.out.join('\n'), readFileSync(summary, 'utf8')]) {
      expect(text).toContain(`changed:\n  - ${PATH}`)
      expect(text).toContain(`pinned text:\n  - ${PATH}: pinned text differs from the generated text`)
      expect(text.indexOf('pinned text:')).toBeLessThan(text.indexOf(`--- a/${PATH}`))
    }
  })
})
