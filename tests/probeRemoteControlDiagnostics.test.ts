import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { errorResultText, scrubDiagnostic } from '../scripts/probe-remote-control-core'
import { run } from '../scripts/probe-remote-control'

// The probe says why a live run failed (stderr only, short, scrubbed). No login, no network, no real claude: a fake `query`.

describe('scrubDiagnostic', () => {
  it('collapses whitespace and cuts at the limit with an ellipsis', () => {
    expect(scrubDiagnostic('a\n  b\tc')).toBe('a b c')
    expect(scrubDiagnostic('word '.repeat(100), 12)).toBe('word word wo…')
    expect(scrubDiagnostic('word '.repeat(100)).length).toBe(301)
  })

  it('removes urls, sk- tokens and long opaque strings but keeps ordinary words and paths', () => {
    const text = 'Not logged in https://claude.ai/login?code=abc sk-ant-oat01-ABCDEFGH12345678 ' + 'Z'.repeat(40) + ' in /var/folders/9l/x/T/rc-m1-config'
    const out = scrubDiagnostic(text)
    expect(out).not.toContain('claude.ai/login')
    expect(out).not.toContain('sk-ant')
    expect(out).not.toContain('ZZZZZZZZ')
    expect(out).toContain('Not logged in')
    expect(out).toContain('/var/folders/9l/x/T/rc-m1-config')
  })
})

describe('errorResultText', () => {
  it('is the scrubbed subtype and text of an error result, and undefined for everything else', () => {
    expect(errorResultText({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Not logged in' })).toBe('error_during_execution: Not logged in')
    expect(errorResultText({ type: 'result', subtype: 'error_max_turns', is_error: true, errors: ['one', 'two'] })).toBe('error_max_turns: one; two')
    expect(errorResultText({ type: 'result', subtype: 'success', is_error: false, result: 'THE-ANSWER' })).toBeUndefined()
    expect(errorResultText({ type: 'assistant', is_error: true, result: 'x' })).toBeUndefined()
    expect(errorResultText('nope')).toBeUndefined()
  })
})

describe('probe-remote-control live run diagnostics', () => {
  let tmp: string
  let scratch: string
  let cfg: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-rc-diag-')))
    scratch = join(tmp, 'scratch')
    cfg = join(tmp, 'config')
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  type Q = (args: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => AsyncIterable<unknown>
  const harness = (query: Q): { lines: string[]; errs: string[]; deps: Record<string, unknown> } => {
    const lines: string[] = []
    const errs: string[] = []
    return { lines, errs, deps: { query, write: (l: string) => lines.push(l), err: (l: string) => errs.push(l), pmset: async () => '', ask: async () => 'skip' } }
  }
  const go = (h: ReturnType<typeof harness>): Promise<number> => run(['--live', scratch, '--route', 'setting', '--hold', '0'], { PROBE_CONFIG_DIR: cfg }, h.deps as never)

  it('a thrown error prints its message to stderr, scrubbed and short, and never into the A2 line', async () => {
    const h = harness(() => {
      throw new Error('Claude Code process exited with code 1 ' + 'T'.repeat(50))
    })
    expect(await go(h)).not.toBe(0)
    const err = h.errs.join('\n')
    expect(err).toContain('probe: query threw: Claude Code process exited with code 1')
    expect(err).not.toContain('TTTTTTTT')
    expect(h.lines.join('\n')).not.toContain('exited with code')
    const line = JSON.parse(h.lines.find((l) => l.startsWith('{'))!) as { facts: Record<string, unknown> }
    expect(Object.keys(line.facts).sort()).toEqual(
      ['caffeinateAssertions', 'holdSeconds', 'initFieldNamesWithRemoteOrBridge', 'listedByUser', 'resultOk', 'route', 'subtypes', 'typesAfterResult'].sort()
    )
  })

  it('an error result prints its subtype and text to stderr; a success result prints no text at all', async () => {
    const failing = harness(({ prompt }) =>
      (async function* () {
        await prompt[Symbol.asyncIterator]().next()
        yield { type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Not logged in. Please run /login' }
      })()
    )
    await go(failing)
    expect(failing.errs.join('\n')).toContain('probe: error result: error_during_execution: Not logged in. Please run /login')

    const fine = harness(({ prompt }) =>
      (async function* () {
        await prompt[Symbol.asyncIterator]().next()
        yield { type: 'result', subtype: 'success', is_error: false, result: 'THE-ANSWER' }
      })()
    )
    await go(fine)
    expect(fine.errs.join('\n')).not.toContain('THE-ANSWER')
    expect(fine.errs.join('\n')).not.toContain('error result')
    expect(fine.errs.join('\n')).not.toContain('stderr')
  })

  it("the claude process's stderr is collected through the query option and printed once, scrubbed, when the run failed", async () => {
    let seen: ((data: string) => void) | undefined
    const h = harness(({ options }) => {
      seen = options['stderr'] as (data: string) => void
      return (async function* () {
        seen?.('Error: credentials missing for sk-ant-oat01-ABCDEFGH12345678\n')
        seen?.('please login\n')
        throw new Error('Claude Code process exited with code 1')
      })()
    })
    await go(h)
    expect(typeof seen).toBe('function')
    const err = h.errs.filter((l) => l.includes('claude stderr'))
    expect(err).toHaveLength(1)
    expect(err[0]).toContain('credentials missing')
    expect(err[0]).toContain('please login')
    expect(err[0]).not.toContain('sk-ant')
  })

  it('a clean run never prints the stderr line even when claude wrote to stderr', async () => {
    const h = harness(({ prompt, options }) =>
      (async function* () {
        ;(options['stderr'] as (data: string) => void)('some noise')
        await prompt[Symbol.asyncIterator]().next()
        yield { type: 'result', subtype: 'success', is_error: false }
      })()
    )
    await go(h)
    expect(h.errs.join('\n')).not.toContain('some noise')
  })
})
