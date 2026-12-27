import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SOURCE_DIRS, SOURCE_FILES, compareTrees, generate, hashLines, literalsOf, runCli, scopeOf } from '../scripts/lib/codexProtocol.mjs'
import { buildCodexEnv } from '../src/main/codex/env'

// Slice 227 (decisions 2605, 2615): the Codex protocol pin. Only temp dirs and a fake binary; the real codex never runs here.

const tmp = (): string => mkdtempSync(join(tmpdir(), 'dozer-codex-protocol-test-'))

const REQUESTS = (type: string): string =>
  `import type { ${type} } from "./v2/${type}";\nexport type ClientRequest = { "method": "thread/start", id: RequestId, params: ${type}, };\n`

/** A small generated tree: thread/start -> ThreadStartParams/Response -> Model; Unused is reached by nothing. */
const tree = (model = 'string'): Record<string, string> => ({
  'ClientRequest.ts': REQUESTS('ThreadStartParams'),
  'ServerRequest.ts': 'export type ServerRequest = never;\n',
  'ServerNotification.ts': 'export type ServerNotification = never;\n',
  'ClientNotification.ts': 'export type ClientNotification = never;\n',
  'v2/ThreadStartParams.ts': 'import type { Model } from "../Model";\nexport type ThreadStartParams = { model: Model };\n',
  'v2/ThreadStartResponse.ts': 'export type ThreadStartResponse = {};\n',
  'Model.ts': `export type Model = ${model};\n`,
  'Unused.ts': 'export type Unused = 1;\n'
})

/** A /bin/sh stand-in for `codex app-server generate-ts --out <dir>`: copies `files` to $4 and dumps its environment. */
function fakeBinary(files: Record<string, string>): { binary: string; envDump: string } {
  const root = tmp()
  const source = join(root, 'source')
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(source, name)), { recursive: true })
    writeFileSync(join(source, name), text)
  }
  const binary = join(root, 'codex')
  const envDump = join(root, 'env.txt')
  writeFileSync(binary, `#!/bin/sh\n[ "$1 $2 $3" = "app-server generate-ts --out" ] || exit 9\n/usr/bin/env > "${envDump}"\n/bin/cp -R "${source}/." "$4"\n`)
  chmodSync(binary, 0o755)
  return { binary, envDump }
}

function deps(files: Record<string, string>, pinDir: string, version: string): Parameters<typeof runCli>[1] & { out: string[] } {
  const out: string[] = []
  const sources = tmp()
  writeFileSync(join(sources, 'runner.ts'), "peer.request('thread/start', {})\n")
  writeFileSync(join(sources, 'devFakeCodex.ts'), "'thread/unused'\n")
  return { binary: fakeBinary(files).binary, pinDir, sourcePaths: [sources], version, buildEnv: buildCodexEnv, log: (line: string) => out.push(line), out, env: {} }
}

describe('codex protocol pin: the repo pin (decision 2615 as amended by waldo, 2026-12-23)', () => {
  it('takes its method names from the account code and from the session code', () => {
    expect(SOURCE_DIRS).toEqual(['src/main/codex', 'src/main/sessions/codex'])
  })

  it('takes thread/read from the archive replay, that file only, and compares its types', () => {
    expect(SOURCE_FILES).toEqual(['src/main/archive/codexReplay.ts'])
    const scope = JSON.parse(readFileSync(join(__dirname, '../docs/codex-protocol/scope.json'), 'utf8')) as { names: string[]; files: string[] }
    expect(scope.names).toContain('thread/read')
    expect(scope.files).toEqual(expect.arrayContaining(['v2/ThreadReadParams.ts', 'v2/ThreadReadResponse.ts']))
  })

  it('compares the types of the session protocol: threads, turns, items and approvals', () => {
    const scope = JSON.parse(readFileSync(join(__dirname, '../docs/codex-protocol/scope.json'), 'utf8')) as { names: string[]; files: string[] }
    expect(scope.names).toEqual(expect.arrayContaining(['thread/start', 'turn/start', 'item/started', 'item/commandExecution/requestApproval']))
    expect(scope.files).toEqual(expect.arrayContaining(['v2/TurnStartParams.ts', 'v2/CommandExecutionRequestApprovalResponse.ts']))
    for (const file of scope.files) expect(existsSync(join(__dirname, '../docs/codex-protocol', file))).toBe(true)
  })
})

describe('codex protocol pin: comparing', () => {
  it('reports no change for two equal hash lists', () => {
    expect(compareTrees({ 'a.ts': '1', 'b.ts': '2' }, { 'a.ts': '1', 'b.ts': '2' })).toEqual({ added: [], removed: [], changed: [] })
  })

  it('holds a path with another hash in changed', () => {
    expect(compareTrees({ 'a.ts': '1', 'b.ts': '2' }, { 'a.ts': '1', 'b.ts': '3' }).changed).toEqual(['b.ts'])
  })

  it('holds a new path in added and a missing one in removed', () => {
    expect(compareTrees({ 'a.ts': '1' }, { 'b.ts': '1' })).toEqual({ added: ['b.ts'], removed: ['a.ts'], changed: [] })
  })

  it('writes hash lines sorted by path as <sha256>  <path>', () => {
    expect(hashLines({ 'v2/b.ts': 'bb', 'a.ts': 'aa', 'Z.ts': 'zz' })).toBe('zz  Z.ts\naa  a.ts\nbb  v2/b.ts\n')
  })
})

describe('codex protocol pin: the scope', () => {
  it('takes what a used method reaches through imports, and nothing else', () => {
    const scope = scopeOf(
      {
        'ServerNotification.ts': 'import type { a } from "./a";\nexport type ServerNotification = { "method": "x/go", "params": a };\n',
        'a.ts': 'import type { b } from "./b";\nexport type a = b;\n',
        'b.ts': 'export type b = 1;\n',
        'c.ts': 'export type c = 1;\n'
      },
      ['x/go', 'image/png']
    )
    expect(scope.names).toEqual(['x/go'])
    expect(scope.files).toEqual(['a.ts', 'b.ts'])
  })

  it('takes the response of a request and of a request without params', () => {
    const scope = scopeOf(
      {
        'ClientRequest.ts': 'export type ClientRequest = { "method": "account/logout", id: RequestId, params: undefined, };\n',
        'v2/LogoutAccountResponse.ts': 'export type LogoutAccountResponse = {};\n'
      },
      ['account/logout']
    )
    expect(scope.files).toEqual(['v2/LogoutAccountResponse.ts'])
  })

  it('follows the import of the union when a type name exists at top level and under v2', () => {
    const scope = scopeOf(
      {
        'ClientRequest.ts': 'import type { XParams } from "./v2/XParams";\nexport type ClientRequest = { "method": "x/go", id: RequestId, params: XParams, };\n',
        'v2/XParams.ts': 'export type XParams = {};\n',
        'v2/XResponse.ts': 'export type XResponse = {};\n',
        'XParams.ts': 'export type XParams = 1;\n',
        'XResponse.ts': 'export type XResponse = 1;\n'
      },
      ['x/go']
    )
    expect(scope.files).toEqual(['v2/XParams.ts', 'v2/XResponse.ts'])
  })

  it('refuses a request whose response type it cannot find', () => {
    const files = { 'ClientRequest.ts': 'export type ClientRequest = { "method": "x/go", id: RequestId, params: undefined, };\n' }
    expect(() => scopeOf(files, ['x/go'])).toThrow(/no response type for x\/go/)
  })

  it('reads the string literals of the sources, in all three quotes', () => {
    expect(literalsOf(["a('x/one'); b(\"x/two\"); c(`x/three`)"])).toEqual(expect.arrayContaining(['x/one', 'x/two', 'x/three']))
  })
})

describe.skipIf(process.platform === 'win32')('codex protocol pin: the command (POSIX fake binary)', () => {
  it('reads the method names of a single source file beside the folders', () => {
    const pinDir = tmp()
    const file = join(tmp(), 'replay.ts')
    writeFileSync(file, "peer.request('thread/start', {})\n")
    expect(runCli(['pin'], { ...deps(tree(), pinDir, '1.0.0'), sourcePaths: [file] })).toBe(0)
    expect(JSON.parse(readFileSync(join(pinDir, 'scope.json'), 'utf8')).names).toEqual(['thread/start'])
  })

  it('generate writes the files and runs the binary on a scratch CODEX_HOME and HOME', () => {
    const { binary, envDump } = fakeBinary(tree())
    const out = join(tmp(), 'out')
    generate({ binary, out, buildEnv: buildCodexEnv })
    expect(readFileSync(join(out, 'Model.ts'), 'utf8')).toBe('export type Model = string;\n')
    const env = Object.fromEntries(readFileSync(envDump, 'utf8').split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
    expect(env['CODEX_HOME']).toContain('dozer-codex-protocol-')
    expect(env['HOME']).toContain('dozer-codex-protocol-')
    expect(env['HOME']).not.toBe(process.env['HOME'])
    expect(existsSync(env['CODEX_HOME'] as string)).toBe(false)
  })

  it('pin writes VERSION, all hashes, scope.json and only the files in scope; check then finds no change', () => {
    const pinDir = tmp()
    expect(runCli(['pin'], deps(tree(), pinDir, '1.0.0'))).toBe(0)
    expect(readFileSync(join(pinDir, 'VERSION'), 'utf8')).toBe('1.0.0\n')
    expect(readFileSync(join(pinDir, 'files.sha256'), 'utf8')).toContain('  Unused.ts\n')
    expect(JSON.parse(readFileSync(join(pinDir, 'scope.json'), 'utf8'))).toEqual({
      names: ['thread/start'],
      files: ['Model.ts', 'v2/ThreadStartParams.ts', 'v2/ThreadStartResponse.ts']
    })
    expect(existsSync(join(pinDir, 'Model.ts'))).toBe(true)
    expect(existsSync(join(pinDir, 'Unused.ts'))).toBe(false)
    const d = deps({ ...tree(), 'Unused.ts': 'export type Unused = 2;\n' }, pinDir, '1.1.0')
    expect(runCli(['check'], d)).toBe(0)
    expect(d.out).toEqual(['codex-protocol: no change (1.0.0 -> 1.1.0)'])
  })

  it('check against the pin of an older output exits 1 with changed, a diff and the step summary', () => {
    const pinDir = tmp()
    runCli(['pin'], deps(tree(), pinDir, '1.0.0'))
    const summary = join(tmp(), 'summary.md')
    const d = { ...deps(tree('number'), pinDir, '1.1.0'), env: { GITHUB_STEP_SUMMARY: summary } }
    expect(runCli(['check'], d)).toBe(1)
    const text = d.out.join('\n')
    expect(text).toContain('changed:\n  - Model.ts')
    expect(text).toContain('-export type Model = string;')
    expect(text).toContain('+export type Model = number;')
    expect(readFileSync(summary, 'utf8')).toContain('+export type Model = number;')
  })

  it('check fails when a file left the scope', () => {
    const pinDir = tmp()
    runCli(['pin'], deps(tree(), pinDir, '1.0.0'))
    const d = deps({ ...tree(), 'v2/ThreadStartParams.ts': 'export type ThreadStartParams = {};\n' }, pinDir, '1.1.0')
    expect(runCli(['check'], d)).toBe(1)
    expect(d.out.join('\n')).toContain('removed:\n  - Model.ts')
  })

  it('caps the diff at 400 lines', () => {
    const pinDir = tmp()
    const lines = (word: string): string => Array.from({ length: 600 }, (_, i) => `// ${word} ${i}`).join('\n')
    runCli(['pin'], deps({ ...tree(), 'Model.ts': lines('old') }, pinDir, '1.0.0'))
    const summary = join(tmp(), 'summary.md')
    const d = { ...deps({ ...tree(), 'Model.ts': lines('new') }, pinDir, '1.1.0'), env: { GITHUB_STEP_SUMMARY: summary } }
    expect(runCli(['check'], d)).toBe(1)
    const text = readFileSync(summary, 'utf8')
    expect(text.split('\n').filter((l) => /^[-+]\/\/ /.test(l)).length).toBeLessThanOrEqual(400)
    expect(text).toContain('(diff cut at 400 lines)')
  })

  it('exits 2 when the binary is missing or fails', () => {
    const missing = { ...deps(tree(), tmp(), '1.0.0'), binary: join(tmp(), 'nothing') }
    expect(runCli(['generate', '--out', join(tmp(), 'o')], missing)).toBe(2)
    expect(runCli(['check'], missing)).toBe(2)
  })
})
