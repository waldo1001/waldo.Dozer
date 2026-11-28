import { describe, expect, it } from 'vitest'
import { pickShell, shellArgs } from '../src/main/terminal/shellEnv'
import { powershellInitScript } from '../src/main/terminal/powershellInit'

const WIN_ENV = { PATH: 'C:\\a;C:\\p7', SystemRoot: 'C:\\Windows' }

describe('the Windows shell (slice 116, B1, B2)', () => {
  it('takes the first pwsh.exe found on PATH', () => {
    expect(pickShell(undefined, () => false, 'win32', WIN_ENV, (p) => p === 'C:\\p7\\pwsh.exe')).toEqual({ path: 'C:\\p7\\pwsh.exe', name: 'pwsh' })
  })

  it('falls back to the built-in Windows PowerShell 5.1 under SystemRoot', () => {
    expect(pickShell(undefined, () => false, 'win32', WIN_ENV, () => false)).toEqual({
      path: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      name: 'powershell'
    })
    const other = pickShell(undefined, () => false, 'win32', { PATH: '', SystemRoot: 'D:\\W' }, () => false)
    expect(other.path.startsWith('D:\\W')).toBe(true)
    expect(other.name).toBe('powershell')
  })

  it('keeps bash as today on other platforms', () => {
    expect(pickShell('/bin/bash', () => true, 'darwin')).toEqual({ path: '/bin/bash', name: 'bash' })
  })

  it.each(['powershell', 'pwsh'] as const)('%s gets the -EncodedCommand init as its fifth argument', (name) => {
    const args = shellArgs(name, '/init')
    expect(args).toHaveLength(5)
    expect(args.slice(0, 4)).toEqual(['-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand'])
    expect(Buffer.from(args[4]!, 'base64').toString('utf16le')).toBe(powershellInitScript({}))
  })

  it('puts no account path or env value in argv', () => {
    const args = shellArgs('pwsh', '/init')
    expect(args.some((a) => a.includes('C:\\acct') || a.includes('/init'))).toBe(false)
    expect(args.join(' ')).not.toContain('C:\\acct')
    expect(Buffer.from(args[4]!, 'base64').toString('utf16le')).not.toContain('C:\\acct')
  })
})
