import { beforeEach, describe, expect, it } from 'vitest'
import {
  ensurePrivateFolder,
  ensurePrivateFolders,
  parseUserSid,
  PRIVATE_ACL_TIMEOUT_MS,
  resetPrivateHomeCacheForTests,
  windowsTool,
  type PrivateHomeDeps
} from '../src/main/platform/privateHome'

type Run = PrivateHomeDeps['run']
type Result = ReturnType<Run>
const res = (o: Partial<Result> = {}): Result => ({ status: 0, stdout: '', stderr: '', timedOut: false, ...o })
const SID = 'S-1-5-21-1-2-3-1001'
const WHOAMI = `"pc\\me","${SID}"\r\n`
const ENTRA_SID = 'S-1-12-1-1-2-3-4'

interface Call {
  file: string
  args: string[]
  timeoutMs: number
}

function fake(opts: {
  platform?: NodeJS.Platform
  whoami?: Partial<Result>
  icacls?: (folder: string, n: number) => Partial<Result>
  mkdir?: (p: string) => void
}): { deps: PrivateHomeDeps; calls: Call[]; made: string[] } {
  const calls: Call[] = []
  const made: string[] = []
  let icaclsN = 0
  const deps: PrivateHomeDeps = {
    platform: opts.platform ?? 'win32',
    env: { SystemRoot: 'C:\\Windows' },
    mkdir: (p) => {
      if (opts.mkdir) opts.mkdir(p)
      made.push(p)
    },
    run: (file, args, timeoutMs) => {
      calls.push({ file, args, timeoutMs })
      if (file.endsWith('whoami.exe')) return res({ stdout: WHOAMI, ...opts.whoami })
      icaclsN++
      return res(opts.icacls ? opts.icacls(args[0] as string, icaclsN) : {})
    }
  }
  return { deps, calls, made }
}
const icaclsCalls = (calls: Call[]): Call[] => calls.filter((c) => c.file.endsWith('icacls.exe'))

describe('privateHome (slice 114a)', () => {
  beforeEach(() => resetPrivateHomeCacheForTests())

  it('does nothing on darwin', () => {
    const { deps, calls, made } = fake({ platform: 'darwin' })
    expect(ensurePrivateFolder('/x', deps)).toBeNull()
    expect(made).toEqual([])
    expect(calls).toEqual([])
  })

  it('windowsTool builds the absolute System32 path', () => {
    expect(windowsTool({ SystemRoot: 'D:\\Win' }, 'icacls')).toBe('D:\\Win\\System32\\icacls.exe')
    expect(windowsTool({}, 'whoami')).toBe('C:\\Windows\\System32\\whoami.exe')
  })

  it('parseUserSid takes the second CSV field when it is a domain or local user SID', () => {
    expect(parseUserSid('"pc\\me","S-1-5-21-1-2-3-1001"\r\n')).toBe('S-1-5-21-1-2-3-1001')
    expect(parseUserSid('"pc\\me","S-1-5-18"')).toBeNull()
    expect(parseUserSid('garbage')).toBeNull()
  })

  it('parseUserSid takes the SID of an Entra ID user (S-1-12-1) and refuses service accounts', () => {
    expect(parseUserSid(`"azuread\\me","${ENTRA_SID}"\r\n`)).toBe(ENTRA_SID)
    expect(parseUserSid('"azuread\\me","S-1-12-1"')).toBeNull()
    expect(parseUserSid('"nt authority\\network service","S-1-5-20"')).toBeNull()
    expect(parseUserSid('"pc\\me","S-1-12-2-1-2-3-4"')).toBeNull()
  })

  it('sets exactly the private ACL', () => {
    const { deps, calls, made } = fake({})
    expect(ensurePrivateFolder('C:\\h', deps)).toBeNull()
    expect(made).toEqual(['C:\\h'])
    expect(calls[0]?.file).toBe('C:\\Windows\\System32\\whoami.exe')
    const icacls = icaclsCalls(calls)[0]
    expect(icacls?.file).toBe('C:\\Windows\\System32\\icacls.exe')
    expect(icacls?.timeoutMs).toBe(10000)
    expect(PRIVATE_ACL_TIMEOUT_MS).toBe(10000)
    expect(icacls?.args).toEqual([
      'C:\\h',
      '/inheritance:r',
      '/grant:r',
      `*${SID}:(OI)(CI)F`,
      '*S-1-5-18:(OI)(CI)F',
      '*S-1-5-32-544:(OI)(CI)F',
      '/Q'
    ])
  })

  it('sets the private ACL for an Entra ID user', () => {
    const { deps, calls } = fake({ whoami: { stdout: `"azuread\\me","${ENTRA_SID}"\r\n` } })
    expect(ensurePrivateFolder('C:\\h', deps)).toBeNull()
    expect(icaclsCalls(calls)[0]?.args).toEqual([
      'C:\\h',
      '/inheritance:r',
      '/grant:r',
      `*${ENTRA_SID}:(OI)(CI)F`,
      '*S-1-5-18:(OI)(CI)F',
      '*S-1-5-32-544:(OI)(CI)F',
      '/Q'
    ])
  })

  it('reports a folder that cannot be created and runs nothing', () => {
    const { deps, calls } = fake({
      mkdir: () => {
        throw Object.assign(new Error('no'), { code: 'EPERM' })
      }
    })
    expect(ensurePrivateFolder('C:\\h', deps)).toBe('could not create the folder (EPERM)')
    expect(calls).toEqual([])
  })

  it('reports whoami failing, by exit code', () => {
    const { deps, calls } = fake({ whoami: { status: 1, stdout: '' } })
    expect(ensurePrivateFolder('C:\\h', deps)).toBe('could not read your Windows account (whoami: 1)')
    expect(icaclsCalls(calls)).toEqual([])
  })

  it('reports whoami timing out', () => {
    const { deps } = fake({ whoami: { status: null, timedOut: true, stdout: '' } })
    expect(ensurePrivateFolder('C:\\h', deps)).toBe('could not read your Windows account (whoami: timeout)')
  })

  it('reports an icacls failure with its stderr, trimmed', () => {
    const { deps } = fake({ icacls: () => ({ status: 5, stderr: 'Toegang geweigerd.\r\n' }) })
    expect(ensurePrivateFolder('C:\\h', deps)).toBe('icacls 5: Toegang geweigerd.')
  })

  it('cuts the icacls output at 300 characters', () => {
    const { deps } = fake({ icacls: () => ({ status: 2, stderr: '', stdout: 'a'.repeat(400) }) })
    const reason = ensurePrivateFolder('C:\\h', deps) as string
    expect(reason.endsWith('a'.repeat(300))).toBe(true)
    expect(reason.endsWith('a'.repeat(301))).toBe(false)
  })

  it('ensurePrivateFolders runs both folders in order', () => {
    const { deps, calls } = fake({})
    expect(ensurePrivateFolders(['C:\\h', 'C:\\u'], deps)).toBeNull()
    expect(icaclsCalls(calls).map((c) => c.args[0])).toEqual(['C:\\h', 'C:\\u'])
  })

  it('skips a folder inside the one before it', () => {
    const { deps, calls } = fake({})
    expect(ensurePrivateFolders(['C:\\h', 'C:\\h\\electron-user-data'], deps)).toBeNull()
    expect(icaclsCalls(calls)).toHaveLength(1)
  })

  it('returns the first failure with its folder', () => {
    const { deps } = fake({ icacls: (_f, n) => (n === 2 ? { status: 5, stderr: 'denied' } : {}) })
    expect(ensurePrivateFolders(['C:\\h', 'C:\\u'], deps)).toEqual({ folder: 'C:\\u', reason: 'icacls 5: denied' })
  })

  it('reads the SID once for two folders', () => {
    const { deps, calls } = fake({})
    ensurePrivateFolders(['C:\\h', 'C:\\u'], deps)
    expect(calls.filter((c) => c.file.endsWith('whoami.exe'))).toHaveLength(1)
  })
})
