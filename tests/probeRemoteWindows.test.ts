import { describe, expect, it } from 'vitest'
// @ts-expect-error the transport probe is plain JavaScript without typings
import { probeSshBinary, probeSshEnv, WINDOWS_SSH_ENV_NAMES } from '../scripts/probe-remote-transport.mjs'

const SEVEN = ['SystemRoot', 'windir', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'ProgramData']
const ALLOWED = ['HOME', 'USER', 'SSH_AUTH_SOCK', 'LANG', 'PATH', ...SEVEN]

describe('probe-remote-transport Windows mode (slice 149a), pure', () => {
  it('WINDOWS_SSH_ENV_NAMES is the 7 names in order', () => {
    expect(WINDOWS_SSH_ENV_NAMES).toEqual(SEVEN)
  })

  it('probeSshBinary on win32 uses OpenSSH under SystemRoot, default C:\\Windows', () => {
    expect(probeSshBinary({ SystemRoot: 'D:\\Win' }, 'win32')).toBe('D:\\Win\\System32\\OpenSSH\\ssh.exe')
    expect(probeSshBinary({}, 'win32')).toBe('C:\\Windows\\System32\\OpenSSH\\ssh.exe')
  })

  it('probeSshBinary honours PROBE_SSH_BIN and falls back to ssh elsewhere', () => {
    expect(probeSshBinary({ PROBE_SSH_BIN: 'X:\\fake.exe', SystemRoot: 'D:\\Win' }, 'win32')).toBe('X:\\fake.exe')
    expect(probeSshBinary({}, 'darwin')).toBe('ssh')
  })

  it("probeSshEnv(e, 'win32') keeps exactly the 12 allowed names", () => {
    const e: Record<string, string> = Object.fromEntries(ALLOWED.map((n) => [n, `v-${n}`]))
    Object.assign(e, { ANTHROPIC_API_KEY: 'a', CLAUDE_CODE_OAUTH_TOKEN: 'b', GH_TOKEN: 'c', TEMP: 'd' })
    const out = probeSshEnv(e, 'win32')
    expect(Object.keys(out).sort()).toEqual([...ALLOWED].sort())
    for (const n of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'GH_TOKEN', 'TEMP']) expect(out).not.toHaveProperty(n)
  })

  it("probeSshEnv(e, 'darwin') returns env itself", () => {
    const e = { PATH: '/bin', ANTHROPIC_API_KEY: 'x' }
    expect(probeSshEnv(e, 'darwin')).toBe(e)
  })
})
