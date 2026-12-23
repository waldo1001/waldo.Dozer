import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OLD_APP_NAME } from '../src/shared/oldNames'
import { compareResults, normalise, PROBES, resultOf } from '../scripts/lib/bumpProbes.mjs'

// Slice 224: the comparison of the no-login Claude probes on the old and the new SDK, and the refusals of scripts/bump-probes.mjs.
// Nothing here runs a probe, installs a package or starts a `claude`.
const SCRIPT = resolve(__dirname, '../scripts/bump-probes.mjs')
const made: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bump-probes-')))
  made.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('normalise', () => {
  it('drops versions, absolute paths, loopback ports and durations', () => {
    expect(normalise('PASS A-1 0.3.355 /tmp/x 127.0.0.1:5123 12ms')).toBe('PASS A-1')
  })
})

describe('resultOf', () => {
  it('keeps the exit code and the verdict and id of every PASS, FAIL and RESULT line', () => {
    const text = 'SDK 0.3.355\nPASS  A (gh, plain): a card\nFAIL  B (x): y\n  PASS indented\nnote: PASS C\n'
    expect(resultOf('probe-bash-permissions', text, 1)).toEqual({ exit: 1, lines: ['PASS A', 'FAIL B'] })
  })

  it('counts only the exit code and the RESULT keys of probe-models', () => {
    const old = 'model opus resolved=claude-opus-5-6 name=Opus\nRESULT opus5.6=yes sonnet5.6=yes\nPASS  supportedModels() answered with at least one row  (3 row(s))\n'
    const neu = 'model opus resolved=claude-opus-6 name=Opus 6\nmodel new resolved=claude-new name=New\nRESULT opus5.6=no sonnet5.6=yes\nPASS  supportedModels() answered with at least one row  (4 row(s))\n'
    const a = resultOf('probe-models', old, 0)
    const b = resultOf('probe-models', neu, 0)
    expect(a.lines).toEqual(['RESULT opus5.6', 'RESULT sonnet5.6'])
    expect(compareResults({ 'probe-models': a }, { 'probe-models': b }).equal).toBe(true)
  })
})

describe('compareResults', () => {
  it('fails on an extra FAIL on the new SDK', () => {
    const got = compareResults({ p: { exit: 1, lines: ['PASS X', 'FAIL Y'] } }, { p: { exit: 1, lines: ['FAIL X', 'FAIL Y'] } })
    expect(got.equal).toBe(false)
    expect(got.diffs).toEqual(['p: old PASS X new FAIL X'])
  })

  it('records a FAIL that both sides have and does not fail on it', () => {
    const side = { p: { exit: 1, lines: ['PASS X', 'FAIL Y'] } }
    expect(compareResults(side, structuredClone(side))).toEqual({ equal: true, diffs: [], recorded: ['p: FAIL Y'] })
  })

  it('pairs repeated ids in order, and reports a missing line and a different exit code', () => {
    const got = compareResults({ p: { exit: 0, lines: ['PASS AFTER:', 'PASS AFTER:'] } }, { p: { exit: 1, lines: ['PASS AFTER:'] } })
    expect(got.equal).toBe(false)
    expect(got.diffs).toEqual(['p: old exit 0 new exit 1', 'p: old PASS AFTER: new -'])
  })

  it('lists the probes of decision 2603, local compact with and without --app-env', () => {
    expect(PROBES.map((p) => p.id)).toEqual(['probe-argv-secrets', 'probe-sdk-delivery', 'probe-auto-unchecked', 'probe-bash-permissions', 'probe-local-compact', 'probe-local-compact-app-env', 'probe-models'])
  })
})

/** `<dir>/<side>/<probe>.txt` and `.exit` for every probe, as `run` writes them. */
function outputs(dir: string, edit?: (side: 'old' | 'new', probe: string) => { text?: string; exit?: number; skip?: boolean }): void {
  for (const side of ['old', 'new'] as const) {
    mkdirSync(join(dir, side), { recursive: true })
    for (const p of PROBES) {
      const e = edit?.(side, p.id) ?? {}
      if (e.skip) continue
      writeFileSync(join(dir, side, `${p.id}.txt`), e.text ?? (p.id === 'probe-models' ? 'RESULT opus5.6=yes\n' : 'PASS  X\n'))
      writeFileSync(join(dir, side, `${p.id}.exit`), `${e.exit ?? 0}\n`)
    }
  }
}
const cli = (args: string[], env: Record<string, string> = {}): { status: number | null; out: string } => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env } })
  return { status: r.status, out: r.stdout + r.stderr }
}

describe('bump-probes.mjs compare', () => {
  it('exits 0 when every probe is equal and writes the table to the step summary', () => {
    const dir = temp()
    outputs(dir)
    const summary = join(temp(), 'summary.md')
    expect(cli(['compare', dir], { GITHUB_STEP_SUMMARY: summary }).status).toBe(0)
    expect(existsSync(summary)).toBe(true)
  })

  it('exits 1 with one line per difference', () => {
    const dir = temp()
    outputs(dir, (side, probe) => (side === 'new' && probe === 'probe-sdk-delivery' ? { text: 'FAIL  X\n' } : {}))
    const got = cli(['compare', dir])
    expect(got.status).toBe(1)
    expect(got.out).toContain('bump-probes: probe-sdk-delivery: old PASS X new FAIL X')
  })

  it('exits 2 when a probe did not run or printed no verdict', () => {
    const missing = temp()
    outputs(missing, (side, probe) => (side === 'old' && probe === 'probe-models' ? { skip: true } : {}))
    expect(cli(['compare', missing]).status).toBe(2)
    const silent = temp()
    outputs(silent, (_side, probe) => (probe === 'probe-auto-unchecked' ? { text: 'STEP 0 FAILED\n', exit: 1 } : {}))
    expect(cli(['compare', silent]).status).toBe(2)
  })
})

describe.skipIf(process.platform === 'win32')('bump-probes.mjs run', () => {
  // Windows: HOME does not move homedir() there, and the job only runs on macOS.
  it('refuses a scratch folder under ~/.claude, ~/.dozer, the old data folder or ~/.clauth with exit 2', () => {
    const home = temp()
    const oldData = `.${OLD_APP_NAME.split(' ')[0]!.toLowerCase()}`
    for (const name of ['.claude', '.dozer', oldData, '.clauth']) {
      const out = join(home, name, 'probes')
      const got = cli(['run', '--base-ref', 'HEAD', '--out', out], { HOME: home })
      expect(got.status, name).toBe(2)
      expect(got.out).toContain(`overlaps ~/${name}`)
      expect(existsSync(out)).toBe(false)
    }
  })
})
