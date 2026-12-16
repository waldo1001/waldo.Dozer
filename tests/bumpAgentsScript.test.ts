import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Slice 86a: scripts/bump-agents.mjs on a scratch git repo with the fake npm of tests/fakes/fakeNpm.mjs.
const root = resolve(__dirname, '..')
const SCRIPT = resolve(root, 'scripts/bump-agents.mjs')
const FAKE_NPM = resolve(root, 'tests/fakes/fakeNpm.mjs')
const USAGE = 'usage: node scripts/bump-agents.mjs check [--json] [--root <dir>] | bump <claude|codex|copilot> [--json] [--root <dir>]'

const dirs: string[] = []
// git writes read-only object files; Electron's Node cannot remove those on Windows (EPERM), so make them writable first.
function writable(dir: string): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name)
    if (e.isDirectory()) writable(f)
    else chmodSync(f, 0o666)
  }
}
function removeTree(dir: string): void {
  if (process.platform === 'win32' && existsSync(dir)) writable(dir)
  rmSync(dir, { recursive: true, force: true })
}
afterEach(() => {
  for (const d of dirs.splice(0)) removeTree(d)
})

// Slice 113 (B3, B6): the two darwin-only packages live in optionalDependencies.
const PINS = {
  '@anthropic-ai/claude-agent-sdk': '0.3.318',
  '@github/copilot-sdk': '1.0.34'
}
const OPTIONAL_PINS = {
  '@openai/codex-darwin-arm64': 'npm:@openai/codex@0.169.0-darwin-arm64',
  '@openai/codex-darwin-x64': 'npm:@openai/codex@0.169.0-darwin-x64',
  '@github/copilot-sdk-darwin-arm64': '1.0.34',
  '@github/copilot-sdk-darwin-x64': '1.0.34'
}

type Data = Record<string, { 'dist-tags': Record<string, string>; versions: Record<string, Record<string, string>> }>

function defaultData(): Data {
  return {
    '@anthropic-ai/claude-agent-sdk': {
      'dist-tags': { latest: '0.3.327' },
      versions: {
        '0.3.318': { version: '0.3.318', claudeCodeVersion: '2.1.318' },
        '0.3.327': { version: '0.3.327', claudeCodeVersion: '2.1.327' }
      }
    },
    // Slice 182: the published x64 twin of the arm64 tag's version is `npm view @openai/codex@<v>-darwin-x64 version`.
    '@openai/codex': {
      'dist-tags': { 'darwin-arm64': '0.170.0-darwin-arm64', 'darwin-x64': '0.170.0-darwin-x64' },
      versions: { '0.170.0-darwin-x64': { version: '0.170.0-darwin-x64' } }
    },
    '@github/copilot-sdk': {
      'dist-tags': { latest: '1.0.35' },
      versions: { '1.0.35': { version: '1.0.35', copilotCliVersion: '1.0.113' } }
    },
    '@github/copilot-sdk-darwin-arm64': {
      'dist-tags': { latest: '1.0.35' },
      versions: { '1.0.35': { version: '1.0.35' } }
    },
    '@github/copilot-sdk-darwin-x64': {
      'dist-tags': { latest: '1.0.35' },
      versions: { '1.0.35': { version: '1.0.35' } }
    }
  }
}

function git(cwd: string, args: string[]) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
}

interface Scratch {
  dir: string
  data: string
  log: string
}

// The two constant files come from the repo with their constants set to the fixture's pins, so the tests do not move with a real bump.
function scratch(opts: { pins?: Record<string, string>; data?: Data } = {}): Scratch {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-bump-agents-'))
  dirs.push(dir)
  const all = { ...PINS, ...OPTIONAL_PINS, ...opts.pins }
  const optional = Object.fromEntries(Object.entries(all).filter(([k]) => k in OPTIONAL_PINS))
  const regular = Object.fromEntries(Object.entries(all).filter(([k]) => !(k in OPTIONAL_PINS)))
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture', dependencies: { ...regular, zod: '4.0.0' }, optionalDependencies: optional }, null, 2) + '\n'
  )
  writeFileSync(join(dir, 'package-lock.json'), '{}\n')
  mkdirSync(join(dir, 'src/main/codex'), { recursive: true })
  mkdirSync(join(dir, 'src/main/copilot'), { recursive: true })
  const pin = (text: string, name: string, value: string) =>
    text.replace(new RegExp(`^export const ${name} = '[^']*'$`, 'm'), `export const ${name} = '${value}'`)
  writeFileSync(
    join(dir, 'src/main/codex/binary.ts'),
    pin(readFileSync(resolve(root, 'src/main/codex/binary.ts'), 'utf8'), 'PINNED_CODEX_VERSION', '0.169.0')
  )
  writeFileSync(
    join(dir, 'src/main/copilot/runtime.ts'),
    pin(pin(readFileSync(resolve(root, 'src/main/copilot/runtime.ts'), 'utf8'), 'PINNED_COPILOT_SDK_VERSION', '1.0.34'), 'PINNED_COPILOT_RUNTIME_VERSION', '1.0.112')
  )
  git(dir, ['init', '-q'])
  git(dir, ['add', '-A'])
  git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init'])
  const data = join(dir, '.fake-npm.json')
  writeFileSync(data, JSON.stringify(opts.data ?? defaultData()))
  return { dir, data, log: join(dir, '.fake-npm.log') }
}

function commit(s: Scratch) {
  git(s.dir, ['add', '-A'])
  git(s.dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'edit'])
}

function run(s: Scratch, args: string[], env: Record<string, string> = {}) {
  chmodSync(FAKE_NPM, 0o755)
  const r = spawnSync('node', [SCRIPT, ...args, '--root', s.dir], {
    encoding: 'utf8',
    env: {
      PATH: process.env['PATH'] ?? '',
      HOME: process.env['HOME'] ?? '',
      AGENTS_BUMP_NPM: FAKE_NPM,
      FAKE_NPM_DATA: s.data,
      FAKE_NPM_LOG: s.log,
      ...env
    }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

const installs = (s: Scratch): string[][] =>
  existsSync(s.log)
    ? readFileSync(s.log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as string[])
    : []
const read = (s: Scratch, f: string): string => readFileSync(join(s.dir, f), 'utf8')

describe('bump-agents check (86a, B1.5)', () => {
  it('prints every provider as behind in JSON', () => {
    const s = scratch()
    const r = run(s, ['check', '--json'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out)).toEqual({
      providers: [
        { provider: 'claude', pinned: '0.3.318', latest: '0.3.327', status: 'behind' },
        { provider: 'codex', pinned: '0.169.0', latest: '0.170.0', status: 'behind' },
        { provider: 'copilot', pinned: '1.0.34', latest: '1.0.35', status: 'behind' }
      ]
    })
    expect(r.out.trim().split('\n')).toHaveLength(1)
  })

  it('prints one padded line per provider in text', () => {
    const r = run(scratch(), ['check'])
    expect(r.code).toBe(0)
    expect(r.out.split('\n')).toContain('claude  0.3.318 -> 0.3.327  behind')
    expect(r.out.trim().split('\n')).toHaveLength(3)
  })

  it('shows only the pinned version when current', () => {
    const data = defaultData()
    data['@github/copilot-sdk']!['dist-tags'] = { latest: '1.0.34' }
    const r = run(scratch({ data }), ['check'])
    expect(r.out.split('\n')).toContain('copilot 1.0.34  current')
  })

  it('refuses a codex tag that is not a stable X.Y.Z', () => {
    const data = defaultData()
    data['@openai/codex']!['dist-tags'] = { 'darwin-arm64': '0.171.0-alpha.13-darwin-arm64' }
    const r = run(scratch({ data }), ['check'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('not a stable X.Y.Z')
    expect(r.out).toBe('')
  })

  it('refuses a codex tag without the -darwin-arm64 suffix', () => {
    const data = defaultData()
    data['@openai/codex']!['dist-tags'] = { 'darwin-arm64': '0.170.0' }
    const r = run(scratch({ data }), ['check'])
    expect(r.code).toBe(1)
    expect(r.err).toContain("refusing: @openai/codex darwin-arm64 is '0.170.0', not a stable X.Y.Z")
    expect(r.out).toBe('')
  })

  it('refuses a copilot latest that is a preview', () => {
    const data = defaultData()
    data['@github/copilot-sdk']!['dist-tags'] = { latest: '1.0.35-preview.0' }
    const r = run(scratch({ data }), ['check'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('not a stable X.Y.Z')
  })

  it('refuses copilot pins that differ', () => {
    const r = run(scratch({ pins: { '@github/copilot-sdk-darwin-arm64': '1.0.33' } }), ['check'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('refusing: copilot pins differ: @github/copilot-sdk 1.0.34, @github/copilot-sdk-darwin-arm64 1.0.33, @github/copilot-sdk-darwin-x64 1.0.34')
  })

  it('slice 182: refuses a copilot x64 twin that differs, with the three-name text', () => {
    const r = run(scratch({ pins: { '@github/copilot-sdk-darwin-x64': '1.0.33' } }), ['check'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('refusing: copilot pins differ: @github/copilot-sdk 1.0.34, @github/copilot-sdk-darwin-arm64 1.0.34, @github/copilot-sdk-darwin-x64 1.0.33')
    expect(r.out).toBe('')
  })

  it('slice 182: refuses codex arches on different versions, in check and before any install in bump', () => {
    const s = scratch({ pins: { '@openai/codex-darwin-x64': 'npm:@openai/codex@0.168.0-darwin-x64' } })
    const c = run(s, ['check'])
    expect(c.code).toBe(1)
    expect(c.err).toContain('refusing: codex pins differ: arm64 0.169.0, x64 0.168.0')
    const b = run(s, ['bump', 'codex'])
    expect(b.code).toBe(1)
    expect(b.err).toContain('refusing: codex pins differ: arm64 0.169.0, x64 0.168.0')
    expect(installs(s)).toEqual([])
  })

  it('slice 182: refuses a codex x64 pin that does not parse', () => {
    const r = run(scratch({ pins: { '@openai/codex-darwin-x64': '0.169.0' } }), ['check'])
    expect(r.code).toBe(1)
    expect(r.err).toContain("refusing: cannot read the pinned Codex version from package.json ('0.169.0')")
  })

  it('compares versions numerically: 0.3.99 is behind 0.3.100', () => {
    const data = defaultData()
    data['@anthropic-ai/claude-agent-sdk']!['dist-tags'] = { latest: '0.3.100' }
    const r = run(scratch({ pins: { '@anthropic-ai/claude-agent-sdk': '0.3.99' }, data }), ['check', '--json'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out).providers[0]).toEqual({ provider: 'claude', pinned: '0.3.99', latest: '0.3.100', status: 'behind' })
  })

  it('reports ahead when the pin is newer than latest', () => {
    const data = defaultData()
    data['@anthropic-ai/claude-agent-sdk']!['dist-tags'] = { latest: '0.3.100' }
    const r = run(scratch({ pins: { '@anthropic-ai/claude-agent-sdk': '0.3.110' }, data }), ['check', '--json'])
    expect(JSON.parse(r.out).providers[0].status).toBe('ahead')
  })

  it('refuses a codex pin that does not parse', () => {
    const r = run(scratch({ pins: { '@openai/codex-darwin-arm64': '0.169.0' } }), ['check'])
    expect(r.code).toBe(1)
    expect(r.err).toContain("refusing: cannot read the pinned Codex version from package.json ('0.169.0')")
  })
})

describe('bump-agents bump (86a, B1.6)', () => {
  it('claude: one install spec, branch and bundled CLI in the JSON', () => {
    const s = scratch()
    const r = run(s, ['bump', 'claude', '--json'])
    expect(r.code).toBe(0)
    expect(installs(s)).toEqual([['install', '--save-exact', '@anthropic-ai/claude-agent-sdk@0.3.327']])
    expect(JSON.parse(r.out)).toEqual({
      provider: 'claude',
      changed: true,
      from: '0.3.318',
      to: '0.3.327',
      branch: 'agents/claude-0.3.327',
      packages: [{ name: '@anthropic-ai/claude-agent-sdk', from: '0.3.318', to: '0.3.327' }],
      extra: { label: 'bundled CLI', from: '2.1.318', to: '2.1.327' }
    })
  })

  it('claude: an old version npm does not know prints unknown, exits 0 and still installs (87, B1)', () => {
    const data = defaultData()
    delete data['@anthropic-ai/claude-agent-sdk']!.versions['0.3.318']
    const s = scratch({ data })
    const r = run(s, ['bump', 'claude', '--json'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out).extra).toEqual({ label: 'bundled CLI', from: 'unknown', to: '2.1.327' })
    expect(installs(s)).toEqual([['install', '--save-exact', '@anthropic-ai/claude-agent-sdk@0.3.327']])
  })

  it('claude: the old CLI comes from npm, never from node_modules (87, B1)', () => {
    const s = scratch()
    mkdirSync(join(s.dir, 'node_modules/@anthropic-ai/claude-agent-sdk'), { recursive: true })
    writeFileSync(join(s.dir, 'node_modules/@anthropic-ai/claude-agent-sdk/package.json'), JSON.stringify({ version: '0.3.318', claudeCodeVersion: '9.9.9' }))
    const r = run(s, ['bump', 'claude', '--json'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out).extra.from).toBe('2.1.318')
  })

  it('claude: text output names the bump and the bundled CLI', () => {
    const r = run(scratch(), ['bump', 'claude'])
    expect(r.out).toContain('bumped claude 0.3.318 -> 0.3.327')
    expect(r.out).toContain('bundled CLI 2.1.318 -> 2.1.327')
  })

  it('codex bump: installs(s) equals the two calls, arm64 first and x64 second', () => {
    const s = scratch()
    const before = read(s, 'src/main/codex/binary.ts')
    const r = run(s, ['bump', 'codex', '--json'])
    expect(r.code).toBe(0)
    expect(installs(s)).toEqual([
      ['install', '--save-exact', '--save-optional', '@openai/codex-darwin-arm64@npm:@openai/codex@0.170.0-darwin-arm64'],
      ['install', '--save-exact', '--save-optional', '@openai/codex-darwin-x64@npm:@openai/codex@0.170.0-darwin-x64']
    ])
    const pkg = JSON.parse(read(s, 'package.json')) as { dependencies: Record<string, string>; optionalDependencies: Record<string, string> }
    expect(pkg.optionalDependencies['@openai/codex-darwin-arm64']).toBe('npm:@openai/codex@0.170.0-darwin-arm64')
    expect(pkg.optionalDependencies['@openai/codex-darwin-x64']).toBe('npm:@openai/codex@0.170.0-darwin-x64')
    expect(pkg.dependencies['@openai/codex-darwin-arm64']).toBeUndefined()
    expect(pkg.dependencies['@openai/codex-darwin-x64']).toBeUndefined()
    expect(read(s, 'src/main/codex/binary.ts')).toBe(before.replace("PINNED_CODEX_VERSION = '0.169.0'", "PINNED_CODEX_VERSION = '0.170.0'"))
    expect(read(s, 'src/main/codex/binary.ts')).toContain("PINNED_CODEX_VERSION = '0.170.0'")
    const out = JSON.parse(r.out)
    expect(out.packages).toEqual([
      { name: '@openai/codex-darwin-arm64', from: '0.169.0', to: '0.170.0' },
      { name: '@openai/codex-darwin-x64', from: '0.169.0', to: '0.170.0' }
    ])
    expect(out.extra).toBeUndefined()
    expect(out.branch).toBe('agents/codex-0.170.0')
  })

  it('copilot bump: three installs in order, both platform packages optional, and both constants rewritten', () => {
    const s = scratch()
    const before = read(s, 'src/main/copilot/runtime.ts')
    const r = run(s, ['bump', 'copilot', '--json'])
    expect(r.code).toBe(0)
    expect(installs(s)).toEqual([
      ['install', '--save-exact', '@github/copilot-sdk@1.0.35'],
      ['install', '--save-exact', '--save-optional', '@github/copilot-sdk-darwin-arm64@1.0.35'],
      ['install', '--save-exact', '--save-optional', '@github/copilot-sdk-darwin-x64@1.0.35']
    ])
    expect(read(s, 'src/main/copilot/runtime.ts')).toBe(
      before.replace("PINNED_COPILOT_SDK_VERSION = '1.0.34'", "PINNED_COPILOT_SDK_VERSION = '1.0.35'").replace("PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'", "PINNED_COPILOT_RUNTIME_VERSION = '1.0.113'")
    )
    const out = JSON.parse(r.out)
    expect(out.packages).toEqual([
      { name: '@github/copilot-sdk', from: '1.0.34', to: '1.0.35' },
      { name: '@github/copilot-sdk-darwin-arm64', from: '1.0.34', to: '1.0.35' },
      { name: '@github/copilot-sdk-darwin-x64', from: '1.0.34', to: '1.0.35' }
    ])
    expect(out.extra).toEqual({ label: 'runtime', from: '1.0.112', to: '1.0.113' })
  })

  it('copilot: a failed first install stops before the second and leaves runtime.ts alone', () => {
    const s = scratch()
    const before = read(s, 'src/main/copilot/runtime.ts')
    const r = run(s, ['bump', 'copilot'], { FAKE_NPM_INSTALL_EXIT: '1' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('npm install failed (exit 1)')
    expect(installs(s)).toHaveLength(1)
    expect(read(s, 'src/main/copilot/runtime.ts')).toBe(before)
  })

  it('copilot: text output names the runtime', () => {
    const r = run(scratch(), ['bump', 'copilot'])
    expect(r.out).toContain('bumped copilot 1.0.34 -> 1.0.35')
    expect(r.out).toContain('runtime 1.0.112 -> 1.0.113')
  })

  it('copilot: a platform package that is not published refuses before any write', () => {
    const data = defaultData()
    delete data['@github/copilot-sdk-darwin-arm64']!.versions['1.0.35']
    const s = scratch({ data })
    const r = run(s, ['bump', 'copilot'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('refusing: @github/copilot-sdk-darwin-arm64@1.0.35 is not published')
    expect(installs(s)).toEqual([])
    expect(read(s, 'package.json')).toContain('"@github/copilot-sdk": "1.0.34"')
    expect(read(s, 'src/main/copilot/runtime.ts')).toContain("PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'")
  })

  it('slice 182 copilot: the x64 platform package not published refuses before any install', () => {
    const data = defaultData()
    delete data['@github/copilot-sdk-darwin-x64']!.versions['1.0.35']
    const s = scratch({ data })
    const before = read(s, 'src/main/copilot/runtime.ts')
    const r = run(s, ['bump', 'copilot'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('refusing: @github/copilot-sdk-darwin-x64@1.0.35 is not published')
    expect(installs(s)).toEqual([])
    expect(read(s, 'src/main/copilot/runtime.ts')).toBe(before)
  })

  it('slice 182 codex: the x64 twin not published refuses before any install', () => {
    const data = defaultData()
    data['@openai/codex']!.versions = {}
    const s = scratch({ data })
    const before = read(s, 'src/main/codex/binary.ts')
    const r = run(s, ['bump', 'codex'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('refusing: @openai/codex@0.170.0-darwin-x64 is not published')
    expect(installs(s)).toEqual([])
    expect(read(s, 'src/main/codex/binary.ts')).toBe(before)
    expect(read(s, 'package.json')).toContain('npm:@openai/codex@0.169.0-darwin-arm64')
  })

  it('slice 182 codex: a failed x64 install stops there and leaves binary.ts alone', () => {
    const s = scratch()
    const before = read(s, 'src/main/codex/binary.ts')
    const r = run(s, ['bump', 'codex'], { FAKE_NPM_INSTALL_FAIL_AT: '2' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('npm install failed (exit 1)')
    expect(installs(s)).toHaveLength(2)
    expect(read(s, 'src/main/codex/binary.ts')).toBe(before)
  })

  it('slice 182 copilot: a failed x64 install (the third call) leaves runtime.ts alone', () => {
    const s = scratch()
    const before = read(s, 'src/main/copilot/runtime.ts')
    const r = run(s, ['bump', 'copilot'], { FAKE_NPM_INSTALL_FAIL_AT: '3' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('npm install failed (exit 1)')
    expect(installs(s)).toHaveLength(3)
    expect(read(s, 'src/main/copilot/runtime.ts')).toBe(before)
  })

  it('copilot: a runtime version that is not stable refuses', () => {
    const data = defaultData()
    data['@github/copilot-sdk']!.versions['1.0.35']!['copilotCliVersion'] = '1.0.113-0'
    const s = scratch({ data })
    const r = run(s, ['bump', 'copilot'])
    expect(r.code).toBe(1)
    expect(r.err).toContain("refusing: @github/copilot-sdk@1.0.35 has no stable copilotCliVersion ('1.0.113-0')")
    expect(installs(s)).toEqual([])
  })

  it('claude: a CLI version that is not stable refuses', () => {
    const data = defaultData()
    delete data['@anthropic-ai/claude-agent-sdk']!.versions['0.3.327']!['claudeCodeVersion']
    const s = scratch({ data })
    const r = run(s, ['bump', 'claude'])
    expect(r.code).toBe(1)
    expect(r.err).toContain("has no stable claudeCodeVersion ('')")
    expect(installs(s)).toEqual([])
  })

  it('codex: a constant line that is duplicated refuses before the install', () => {
    const s = scratch()
    const file = join(s.dir, 'src/main/codex/binary.ts')
    writeFileSync(file, readFileSync(file, 'utf8') + "export const PINNED_CODEX_VERSION = '0.169.0'\n")
    commit(s)
    const r = run(s, ['bump', 'codex'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('PINNED_CODEX_VERSION is not exactly once in src/main/codex/binary.ts')
    expect(installs(s)).toEqual([])
  })

  it('refuses uncommitted changes to the pin files', () => {
    const s = scratch()
    writeFileSync(join(s.dir, 'package.json'), read(s, 'package.json').replace('4.0.0', '4.0.1'))
    const r = run(s, ['bump', 'claude'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('refusing: uncommitted changes to the pin files:')
    expect(r.err).toContain('package.json')
    expect(installs(s)).toEqual([])
  })

  it('refuses a root that is not a git work tree', () => {
    const s = scratch()
    removeTree(join(s.dir, '.git'))
    const r = run(s, ['bump', 'claude'])
    expect(r.code).toBe(1)
    expect(r.err).toContain(`refusing: ${s.dir} is not a git work tree`)
  })

  it('does nothing when the pin is current', () => {
    const data = defaultData()
    data['@github/copilot-sdk']!['dist-tags'] = { latest: '1.0.34' }
    const s = scratch({ data })
    const r = run(s, ['bump', 'copilot'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('copilot is current (1.0.34); nothing to do')
    expect(installs(s)).toEqual([])
    const j = run(s, ['bump', 'copilot', '--json'])
    expect(JSON.parse(j.out)).toEqual({ provider: 'copilot', changed: false, pinned: '1.0.34', latest: '1.0.34' })
  })

  it('reports a failed npm install and leaves the constants alone', () => {
    const s = scratch()
    const r = run(s, ['bump', 'codex'], { FAKE_NPM_INSTALL_EXIT: '3' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('npm install failed (exit 3)')
    expect(read(s, 'src/main/codex/binary.ts')).toContain("PINNED_CODEX_VERSION = '0.169.0'")
  })

  it('never edits tests/argvSecrets.test.ts or VERSION', () => {
    const s = scratch()
    mkdirSync(join(s.dir, 'tests'))
    writeFileSync(join(s.dir, 'tests/argvSecrets.test.ts'), "'0.3.318'\n")
    writeFileSync(join(s.dir, 'VERSION'), '1.0.0\n')
    commit(s)
    run(s, ['bump', 'claude'])
    expect(read(s, 'tests/argvSecrets.test.ts')).toBe("'0.3.318'\n")
    expect(read(s, 'VERSION')).toBe('1.0.0\n')
  })
})

describe('bump-agents usage (86a, B1.1)', () => {
  it('exits 2 with the usage line for an unknown provider', () => {
    const r = run(scratch(), ['bump', 'gemini'])
    expect(r.code).toBe(2)
    expect(r.err).toContain(USAGE)
  })

  it('exits 2 with no arguments and for an unknown command', () => {
    const none = spawnSync('node', [SCRIPT], { encoding: 'utf8' })
    expect(none.status).toBe(2)
    expect(none.stderr).toContain(USAGE)
    expect(run(scratch(), ['frobnicate']).code).toBe(2)
  })
})
