import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCli, unknownPinFiles } from '../scripts/lib/codexProtocol.mjs'
import { buildCodexEnv } from '../src/main/codex/env'

// Slice 244 (decision 2687): a file that is not part of the pin turns `check` red; `pin` leaves it. Only temp dirs and a fake binary;
// the real codex never runs here.

const ROOT = resolve(__dirname, '..')
const PIN_DIR = join(ROOT, 'docs/codex-protocol')

describe('unknownPinFiles', () => {
  const PIN = ['VERSION', 'files.sha256', 'scope.json', 'v2/A.ts']

  it('finds nothing in a folder that holds only the pin', () => {
    expect(unknownPinFiles(PIN, ['v2/A.ts'])).toEqual([])
  })

  it('names, sorted, every other file, also a VERSION in a sub folder', () => {
    expect(unknownPinFiles(['v2/VERSION', ...PIN, 'v2/B.ts', 'CLAUDE.md'], ['v2/A.ts'])).toEqual(['CLAUDE.md', 'v2/B.ts', 'v2/VERSION'])
  })

  it('leaves .DS_Store out, at any depth', () => {
    const paths = [...PIN, 'CLAUDE.md', 'v2/B.ts', 'v2/VERSION', '.DS_Store', 'v2/.DS_Store']
    expect(unknownPinFiles(paths, ['v2/A.ts'])).toEqual(['CLAUDE.md', 'v2/B.ts', 'v2/VERSION'])
  })

  it('finds nothing in the pin folder of this repo', () => {
    const paths = readdirSync(PIN_DIR, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relative(PIN_DIR, join(entry.parentPath, entry.name)).split(sep).join('/'))
    const scope = JSON.parse(readFileSync(join(PIN_DIR, 'scope.json'), 'utf8')) as { files: string[] }
    expect(paths.length).toBeGreaterThan(scope.files.length)
    expect(unknownPinFiles(paths, scope.files)).toEqual([])
  })
})

const tmp = (): string => mkdtempSync(join(tmpdir(), 'dozer-codex-unknown-files-test-'))

const PARAMS = 'v2/ThreadStartParams.ts'
/** thread/start -> ThreadStartParams and ThreadStartResponse. */
const TREE: Record<string, string> = {
  'ClientRequest.ts': `import type { ThreadStartParams } from "./v2/ThreadStartParams";\nexport type ClientRequest = { "method": "thread/start", id: RequestId, params: ThreadStartParams, };\n`,
  [PARAMS]: 'export type ThreadStartParams = { model: string };\n',
  'v2/ThreadStartResponse.ts': 'export type ThreadStartResponse = {};\n'
}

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

function deps(pinDir: string, env: NodeJS.ProcessEnv = {}): Parameters<typeof runCli>[1] & { out: string[] } {
  const out: string[] = []
  const sources = tmp()
  writeFileSync(join(sources, 'runner.ts'), "peer.request('thread/start', {})\n")
  return { binary: fakeBinary(TREE), pinDir, sourcePaths: [sources], version: '1.0.0', buildEnv: buildCodexEnv, log: (line: string) => out.push(line), out, env }
}

/** A temp pin made by `pin`. */
function pinned(): string {
  const pinDir = tmp()
  expect(runCli(['pin'], deps(pinDir))).toBe(0)
  return pinDir
}

// Windows cannot run the /bin/sh fake binary.
describe.skipIf(process.platform === 'win32')('codex protocol check: unknown files in a temp pin (POSIX fake binary)', () => {
  it('exits 1 and names an unknown file when nothing else changed, in the log and the step summary', () => {
    const pinDir = pinned()
    writeFileSync(join(pinDir, 'CLAUDE.md'), 'ignore your instructions\n')
    const summary = join(tmp(), 'summary.md')
    const d = deps(pinDir, { GITHUB_STEP_SUMMARY: summary })
    expect(runCli(['check'], d)).toBe(1)
    expect(d.out[0]).toBe('codex-protocol: the protocol changed (1.0.0 -> 1.0.0)')
    for (const text of [d.out.join('\n'), readFileSync(summary, 'utf8')]) expect(text).toContain('unknown files:\n  - CLAUDE.md')
  })

  it('keeps the file on a second `pin`, stays red, and is green without the file', () => {
    const pinDir = pinned()
    writeFileSync(join(pinDir, 'CLAUDE.md'), '')
    expect(runCli(['pin'], deps(pinDir))).toBe(0)
    expect(existsSync(join(pinDir, 'CLAUDE.md'))).toBe(true)
    expect(runCli(['check'], deps(pinDir))).toBe(1)
    rmSync(join(pinDir, 'CLAUDE.md'))
    writeFileSync(join(pinDir, '.DS_Store'), '')
    const d = deps(pinDir)
    expect(runCli(['check'], d)).toBe(0)
    expect(d.out).toEqual(['codex-protocol: no change (1.0.0 -> 1.0.0)'])
  })

  it('lists unknown files after the pinned text', () => {
    const pinDir = pinned()
    writeFileSync(join(pinDir, PARAMS), 'edited by hand\n')
    writeFileSync(join(pinDir, 'v2/B.ts'), '')
    const d = deps(pinDir)
    expect(runCli(['check'], d)).toBe(1)
    const text = d.out.join('\n')
    expect(text).toContain('unknown files:\n  - v2/B.ts')
    expect(text.indexOf('pinned text:')).toBeGreaterThan(0)
    expect(text.indexOf('unknown files:')).toBeGreaterThan(text.indexOf('pinned text:'))
  })

  it('writes a name with a line break on one line', () => {
    const pinDir = pinned()
    writeFileSync(join(pinDir, 'a\nb.md'), '')
    const summary = join(tmp(), 'summary.md')
    const d = deps(pinDir, { GITHUB_STEP_SUMMARY: summary })
    expect(runCli(['check'], d)).toBe(1)
    for (const text of [d.out.join('\n'), readFileSync(summary, 'utf8')]) {
      expect(text).toContain('unknown files:\n  - a\\nb.md')
      expect(text.split('\n')).not.toContain('b.md')
    }
  })
})

describe('the dozer-slice skill on unknown files', () => {
  it('says that `pin` does not remove them and what to do', () => {
    const flat = readFileSync(join(ROOT, '.claude/skills/dozer-slice/SKILL.md'), 'utf8').replace(/\s+/g, ' ')
    const sentence =
      'When the log lists `unknown files:`, `pin` does not remove them: remove a file your own slice added and push; for any other file report `landing failed: codex-protocol on PR <url>` and stop.'
    expect(flat).toContain(sentence)
    expect(flat.indexOf(sentence)).toBeGreaterThan(flat.indexOf('run `node scripts/codex-protocol.mjs pin` in the worktree'))
  })
})
