import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SETUP_CHECK_IDS, fillerInstructions, hasWord, maskSecrets, mayApproveMcp, parseSetupOnly, skillRootOf } from '../scripts/probe-copilot-setup'

const ALL = Array.from({ length: 11 }, (_, i) => `C-${i + 1}`)

describe('probe-copilot-setup: SETUP_CHECK_IDS and parseSetupOnly', () => {
  it('has eleven ids, C-1 to C-11 in order', () => {
    expect([...SETUP_CHECK_IDS]).toEqual(ALL)
  })

  it('parseSetupOnly(undefined) is all eleven ids', () => {
    expect(parseSetupOnly(undefined)).toEqual(ALL)
  })

  it('parseSetupOnly sorts by number and drops duplicates', () => {
    expect(parseSetupOnly('C-4,C-1')).toEqual(['C-1', 'C-4'])
    expect(parseSetupOnly('C-10,C-2,C-10')).toEqual(['C-2', 'C-10'])
  })

  it('parseSetupOnly is invalid for an unknown id, a session id, an empty value or a stray word', () => {
    expect(parseSetupOnly('C-12')).toBe('invalid')
    expect(parseSetupOnly('S-1')).toBe('invalid')
    expect(parseSetupOnly('')).toBe('invalid')
    expect(parseSetupOnly('C-1,x')).toBe('invalid')
  })
})

describe('probe-copilot-setup: fillerInstructions', () => {
  it('is at least the asked bytes, ends with the last line, and every other line is a filler line', () => {
    const text = fillerInstructions(61_440, 'LAST')
    expect(Buffer.byteLength(text)).toBeGreaterThanOrEqual(61_440)
    expect(text.endsWith('LAST')).toBe(true)
    const lines = text.split('\n')
    expect(lines.at(-1)).toBe('LAST')
    for (const line of lines.slice(0, -1)) expect(line).toMatch(/^Filler line \d+\.$/)
  })
})

describe('probe-copilot-setup: skillRootOf', () => {
  const base = resolve('/tmp/S')
  const roots = { skills: join(base, 'skills-root'), project: join(base, 'work', 'C-6') }

  it('says skills-root for a skill under the skills root', () => {
    expect(skillRootOf(join(base, 'skills-root', 'probe-skill', 'SKILL.md'), roots)).toBe('skills-root')
  })

  it('says project for a skill under the project folder', () => {
    expect(skillRootOf(join(base, 'work', 'C-6', '.claude', 'skills', 'x', 'SKILL.md'), roots)).toBe('project')
  })

  it('says other for a folder that only starts with the same characters, and for no path', () => {
    expect(skillRootOf(join(base, 'skills-root-x', 'a'), roots)).toBe('other')
    expect(skillRootOf(join(base, 'work', 'C-61', '.claude', 'skills', 'x', 'SKILL.md'), roots)).toBe('other')
    expect(skillRootOf('', roots)).toBe('other')
  })
})

describe('probe-copilot-setup: mayApproveMcp (probe P-a)', () => {
  it('approves the two fixture servers only; the built-in github server, the project server and anything else are rejected', () => {
    expect(mayApproveMcp('fx')).toBe(true)
    expect(mayApproveMcp('fxh')).toBe(true)
    for (const name of ['github', 'fxp', 'fxo', 'fx2', 'FX', '', undefined, 3]) expect(mayApproveMcp(name)).toBe(false)
  })
})

describe('probe-copilot-setup: maskSecrets', () => {
  it('replaces every occurrence of each secret with <secret> and leaves other text alone', () => {
    const line = 'INFO C-9 a abc123def456 b abc123def456 c ZZ99 ok'
    expect(maskSecrets(line, ['abc123def456', 'ZZ99'])).toBe('INFO C-9 a <secret> b <secret> c <secret> ok')
    expect(maskSecrets('nothing here', ['abc'])).toBe('nothing here')
  })

  it('ignores an empty secret (it would split every character)', () => {
    expect(maskSecrets('abc', [''])).toBe('abc')
  })
})

describe('probe-copilot --live-setup refuses a wrong command line before anything is created', () => {
  // The probe is bundled like waldo runs it (into out/, gitignored) and started with the argument errors that are checked before the
  // in-session refusal and before the scratch tree: nothing is created and no login is touched.
  const USAGE = 'usage: node out/probe/copilot.cjs [--live | --live-sessions [--only S-1,S-3] | --live-setup [--only C-1,C-3]] <scratch folder under /tmp>'
  const bundle = join(process.cwd(), 'out', 'probe', `test-copilot-setup-${process.pid}.cjs`)
  let tmp: string
  const run = (...args: string[]) => spawnSync(process.execPath, [bundle, ...args, tmp], { cwd: tmp, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 30_000 })

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'claunes-copilot-setup-test-'))
    mkdirSync(join(process.cwd(), 'out', 'probe'), { recursive: true })
    // The JS entry of rolldown, run by node: the .bin shim is a .cmd on Windows, which spawnSync cannot start without a shell.
    const built = spawnSync(process.execPath, [join(process.cwd(), 'node_modules', 'rolldown', 'bin', 'cli.mjs'), 'scripts/probe-copilot.ts', '--platform', 'node', '--format', 'cjs', '--file', bundle, '--no-codeSplitting'], { encoding: 'utf8' })
    expect(built.status).toBe(0)
  }, 120_000)
  afterAll(() => {
    rmSync(bundle, { force: true })
    rmSync(tmp, { recursive: true, force: true })
  })

  it('--live-setup with --live exits 2 with the usage line and creates nothing', () => {
    const out = run('--live-setup', '--live')
    expect(out.status).toBe(2)
    expect(out.stderr).toContain(USAGE)
    expect(readdirSync(tmp)).toEqual([])
  })

  it('--live-setup with --live-sessions exits 2 with the usage line', () => {
    const out = run('--live-setup', '--live-sessions')
    expect(out.status).toBe(2)
    expect(out.stderr).toContain(USAGE)
    expect(readdirSync(tmp)).toEqual([])
  })

  it('--live-setup --only C-99 exits 2 with the usage line and creates nothing', () => {
    const out = run('--live-setup', '--only', 'C-99')
    expect(out.status).toBe(2)
    expect(out.stderr).toContain(USAGE)
    expect(readdirSync(tmp)).toEqual([])
  })

  it('--live-sessions --only C-1 and --live-setup --only S-1 are usage errors (each mode takes its own ids)', () => {
    expect(run('--live-sessions', '--only', 'C-1').status).toBe(2)
    expect(run('--live-setup', '--only', 'S-1').status).toBe(2)
    expect(readdirSync(tmp)).toEqual([])
  })
})

describe('hasWord (the probe words carry a lowercase hex suffix)', () => {
  it('finds a word whatever the case of the answer or the word', () => {
    expect(hasWord('KESTREL-249d58 WREN-249d58', 'KESTREL-249d58')).toBe(true)
    expect(hasWord('heron-249d58', 'HERON-249d58')).toBe(true)
    expect(hasWord('HERON-249D58', 'HERON-249d58')).toBe(true)
  })
  it('does not find another suffix', () => {
    expect(hasWord('HERON-249d59', 'HERON-249d58')).toBe(false)
    expect(hasWord('', 'HERON-249d58')).toBe(false)
  })
})
