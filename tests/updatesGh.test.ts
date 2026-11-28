import { describe, expect, it } from 'vitest'
import { GH_DOWNLOAD_MS, GH_LOOKUP_MS, runGh, updateGhEnv } from '../src/main/updates/gh'
import { useScratch, writeScript } from './updatesHelpers'

const scratch = useScratch()

describe('constants', () => {
  it('30 s lookup, 15 min download', () => {
    expect(GH_LOOKUP_MS).toBe(30_000)
    expect(GH_DOWNLOAD_MS).toBe(900_000)
  })
})

describe('updateGhEnv', () => {
  it('holds exactly the allowed keys, the login PATH and no token', () => {
    const env = updateGhEnv('/x/bin', {
      HOME: '/h',
      USER: 'u',
      LANG: 'en_US.UTF-8',
      TMPDIR: '/t',
      ANTHROPIC_API_KEY: 'k',
      GITHUB_TOKEN: 't',
      GH_TOKEN: 't2',
      CLAUDE_CONFIG_DIR: '/c',
      PATH: '/other'
    }, 'darwin')
    expect(env).toEqual({
      HOME: '/h',
      USER: 'u',
      LANG: 'en_US.UTF-8',
      TMPDIR: '/t',
      PATH: '/x/bin',
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      NO_COLOR: '1'
    })
  })
  it('falls back to the process PATH and includes LOGNAME when present', () => {
    const env = updateGhEnv(undefined, { HOME: '/h', LOGNAME: 'l', PATH: '/p' }, 'darwin')
    expect(env['PATH']).toBe('/p')
    expect(env['LOGNAME']).toBe('l')
  })
})

// The stand-in gh is a zsh script (tests/updatesHelpers.ts writeScript); Windows cannot execute it.
describe.skipIf(process.platform === 'win32')('runGh', () => {
  const opts = (gh: string, timeoutMs = 5000) => ({ gh, env: { PATH: '/usr/bin:/bin' }, timeoutMs, cwd: scratch(), platform: 'darwin' as NodeJS.Platform })

  it('a missing executable gives missing', async () => {
    expect(await runGh(['api'], opts('/nonexistent/dir/gh'))).toEqual({ kind: 'missing' })
    expect(await runGh(['api'], opts('gh-that-does-not-exist-xyz'))).toEqual({ kind: 'missing' })
  })
  it('returns stdout on exit 0', async () => {
    const gh = writeScript(`${scratch()}/gh`, 'echo "v0.7.3"')
    expect(await runGh(['api'], opts(gh))).toEqual({ kind: 'ok', stdout: 'v0.7.3\n' })
  })
  it('passes the arguments through', async () => {
    const gh = writeScript(`${scratch()}/gh`, 'print -r -- "$*"')
    expect(await runGh(['release', 'download', 'v1'], opts(gh))).toEqual({ kind: 'ok', stdout: 'release download v1\n' })
  })
  it('the first non-empty stderr line is the reason', async () => {
    const gh = writeScript(`${scratch()}/gh`, 'printf "\\n  HTTP 404: Not Found\\nsecond\\n" >&2; exit 1')
    expect(await runGh(['api'], opts(gh))).toEqual({ kind: 'failed', reason: 'HTTP 404: Not Found', exitCode: 1 })
  })
  it('a non-zero exit with no stderr still gives a reason', async () => {
    const gh = writeScript(`${scratch()}/gh`, 'exit 4')
    const r = await runGh(['api'], opts(gh))
    expect(r).toEqual({ kind: 'failed', reason: 'gh exited with code 4', exitCode: 4 })
  })
  it('a call that outlives the limit gives timed out', async () => {
    const gh = writeScript(`${scratch()}/gh`, 'exec sleep 20')
    const started = Date.now()
    expect(await runGh(['api'], opts(gh, 300))).toEqual({ kind: 'failed', reason: 'timed out' })
    expect(Date.now() - started).toBeLessThan(5000)
  })
  it('cuts a 500-character stderr line to 200', async () => {
    const gh = writeScript(`${scratch()}/gh`, `printf '%s\\n' "${'e'.repeat(500)}" >&2; exit 1`)
    const r = await runGh(['api'], opts(gh))
    expect(r.kind).toBe('failed')
    expect(r.kind === 'failed' && r.reason).toBe('e'.repeat(200))
  })
  it('runs with exactly the given environment', async () => {
    const gh = writeScript(`${scratch()}/gh`, 'print -r -- "${GITHUB_TOKEN:-none} ${MARK:-none}"')
    process.env['GITHUB_TOKEN'] = 'leak'
    try {
      expect(await runGh([], { ...opts(gh), env: { PATH: '/usr/bin:/bin', MARK: 'm' } })).toEqual({ kind: 'ok', stdout: 'none m\n' })
    } finally {
      delete process.env['GITHUB_TOKEN']
    }
  })
})
