import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { foreignPinEntries } from '../scripts/lib/bumpMerge.mjs'
import { runCli } from '../scripts/lib/codexProtocol.mjs'
import { buildCodexEnv } from '../src/main/codex/env'

// Slice 247 (decisions 2704, 2706): the merge step judges git's own list of the pin folder, and every name shows in the output of `check`.
// Only temp dirs, a fake binary and a read of this repo's own tree; the real codex never runs here.

const ROOT = resolve(__dirname, '..')

const blob = (path: string, mode = '100644') => ({ path, mode, type: 'blob' })
const FILES = ['v2/A.ts']
const PIN = [blob('VERSION'), blob('files.sha256'), blob('scope.json'), blob('v2/A.ts'), { path: 'v2', mode: '040000', type: 'tree' }]

describe('foreignPinEntries', () => {
  it('finds nothing in a folder that holds only the pin', () => {
    expect(foreignPinEntries(PIN, FILES)).toEqual([])
  })

  it('names, sorted, a nested repo, a name in another case, a .DS_Store and any other file', () => {
    const more = [{ path: 'evil', mode: '160000', type: 'commit' }, blob('v2/a.ts'), blob('.DS_Store'), blob('CLAUDE.md')]
    expect(foreignPinEntries([...PIN, ...more], FILES)).toEqual(['.DS_Store', 'CLAUDE.md', 'evil', 'v2/a.ts'])
  })

  it.each(['120000', '100755'])('takes a known path with mode %s as foreign', (mode) => {
    for (const path of ['VERSION', 'files.sha256', 'scope.json', 'v2/A.ts']) {
      const entries = PIN.map((e) => (e.path === path ? blob(path, mode) : e))
      expect(foreignPinEntries(entries, FILES)).toEqual([path])
    }
  })

  it('finds nothing in the pin folder of this repo, as git lists it', () => {
    const listed = execFileSync('git', ['ls-tree', '-r', '-z', 'HEAD', '--', 'docs/codex-protocol'], { cwd: ROOT, encoding: 'utf8' })
    const entries = listed.split('\0').filter(Boolean).map((line) => {
      const [meta = '', path = ''] = line.split('\t')
      const [mode = '', type = ''] = meta.split(' ')
      return { path: path.slice('docs/codex-protocol/'.length), mode, type }
    })
    const { files } = JSON.parse(readFileSync(join(ROOT, 'docs/codex-protocol/scope.json'), 'utf8')) as { files: string[] }
    expect(entries.length).toBeGreaterThan(files.length)
    expect(foreignPinEntries(entries, files)).toEqual([])
  })
})

const tmp = (): string => mkdtempSync(join(tmpdir(), 'dozer-codex-pin-tree-test-'))

const PARAMS = 'v2/ThreadStartParams.ts'
/** thread/start -> ThreadStartParams and ThreadStartResponse. */
const tree = (model = 'string'): Record<string, string> => ({
  'ClientRequest.ts': `import type { ThreadStartParams } from "./v2/ThreadStartParams";\nexport type ClientRequest = { "method": "thread/start", id: RequestId, params: ThreadStartParams, };\n`,
  [PARAMS]: `export type ThreadStartParams = { model: ${model} };\n`,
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

function deps(pinDir: string, env: NodeJS.ProcessEnv = {}, files = tree()): Parameters<typeof runCli>[1] & { out: string[] } {
  const out: string[] = []
  const sources = tmp()
  writeFileSync(join(sources, 'runner.ts'), "peer.request('thread/start', {})\n")
  return { binary: fakeBinary(files), pinDir, sourcePaths: [sources], version: '1.0.0', buildEnv: buildCodexEnv, log: (line: string) => out.push(line), out, env }
}

/** A temp pin made by `pin`. */
function pinned(): string {
  const pinDir = tmp()
  expect(runCli(['pin'], deps(pinDir))).toBe(0)
  return pinDir
}

const UUID = /^::stop-commands::([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/

// Windows cannot run the /bin/sh fake binary.
describe.skipIf(process.platform === 'win32')('codex protocol check: every name shows (POSIX fake binary)', () => {
  it('writes a file named ~~~ as a list item, so it closes no block of the step summary', () => {
    const pinDir = pinned()
    writeFileSync(join(pinDir, '~~~'), '')
    const summary = join(tmp(), 'summary.md')
    const d = deps(pinDir, { GITHUB_STEP_SUMMARY: summary })
    expect(runCli(['check'], d)).toBe(1)
    const written = readFileSync(summary, 'utf8')
    for (const text of [d.out.join('\n'), written]) expect(text).toContain('unknown files:\n  - ~~~')
    const lines = written.split('\n')
    expect(lines.slice(lines.indexOf('~~~text') + 1, lines.indexOf('~~~'))).not.toContain('  ~~~')
  })

  it('in CI logs all lines after the first one between ::stop-commands::<token> and ::<token>::', () => {
    const pinDir = pinned()
    writeFileSync(join(pinDir, '~~~'), '')
    // Another generated text, so that a diff is among the lines too.
    const run = (env: NodeJS.ProcessEnv): string[] => {
      const d = deps(pinDir, env, tree('number'))
      expect(runCli(['check'], d)).toBe(1)
      return d.out
    }
    const out = run({ GITHUB_ACTIONS: 'true' })
    expect(out[0]).toBe('codex-protocol: the protocol changed (1.0.0 -> 1.0.0)')
    const token = UUID.exec(out[1] ?? '')?.[1]
    expect(token).toBeDefined()
    expect(out.at(-1)).toBe(`::${token}::`)
    const between = out.slice(2, -1).join('\n')
    expect(between).toContain('unknown files:\n  - ~~~')
    expect(between).toContain('+export type ThreadStartParams = { model: number };')
    // A new token each run, so no name can guess it.
    expect(UUID.exec(run({ GITHUB_ACTIONS: 'true' })[1] ?? '')?.[1]).not.toBe(token)
    expect(run({}).filter((line) => line.startsWith('::'))).toEqual([])
  })

  it('writes a name of scope.json that holds a line break on one line, also under removed', () => {
    const pinDir = pinned()
    const scope = JSON.parse(readFileSync(join(pinDir, 'scope.json'), 'utf8')) as { names: string[]; files: string[] }
    writeFileSync(join(pinDir, 'scope.json'), JSON.stringify({ ...scope, files: [...scope.files, 'x\n~~~'] }))
    const summary = join(tmp(), 'summary.md')
    const d = deps(pinDir, { GITHUB_STEP_SUMMARY: summary })
    expect(runCli(['check'], d)).toBe(1)
    const written = readFileSync(summary, 'utf8')
    for (const text of [d.out.join('\n'), written]) expect(text).toContain('removed:\n  - x\\n~~~')
    // The only line that is a fence by itself closes the block of the lists.
    expect(written.split('\n').filter((line) => line === '~~~')).toHaveLength(1)
  })
})
