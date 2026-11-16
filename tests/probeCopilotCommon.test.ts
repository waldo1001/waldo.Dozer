import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkCopilotScratch, copilotWhere, keychainState, maskLogin, type KeychainRun } from '../scripts/probe-copilot-common'

describe('probe-copilot-common', () => {
  let tmp: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-copilot-test-')))
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  it('checkCopilotScratch refuses the real .copilot, a folder that contains it, and accepts an empty folder strictly inside the scratch root', () => {
    const fakeHome = join(tmp, 'h')
    const where = { scratchRoots: [tmp], real: [join(fakeHome, '.copilot')] }
    mkdirSync(join(fakeHome, '.copilot', 'x'), { recursive: true })
    expect(() => checkCopilotScratch(join(fakeHome, '.copilot', 'x'), where)).toThrow(/overlaps/)
    expect(() => checkCopilotScratch(fakeHome, where)).toThrow(/overlaps/)
    const empty = join(tmp, 'scratch')
    mkdirSync(empty)
    expect(checkCopilotScratch(empty, where)).toBe(empty)
  })

  it('copilotWhere().real holds ~/.copilot, ~/.config/gh and ~/Library/Caches/copilot', () => {
    const real = copilotWhere().real
    expect(real).toContain(join(homedir(), '.copilot'))
    expect(real).toContain(join(homedir(), '.config', 'gh'))
    expect(real).toContain(join(homedir(), 'Library', 'Caches', 'copilot'))
  })

  it('maskLogin keeps the first character only', () => {
    expect(maskLogin('waldo')).toBe('w***')
    expect(maskLogin('')).toBe('***')
  })

  it('keychainState answers absent for exit 44, and exists with the mdat date for exit 0; the command has no -g and no -w', () => {
    const ran: string[] = []
    const absent: KeychainRun = (command, args) => {
      ran.push([command, ...args].join(' '))
      return { status: 44, stdout: '', stderr: 'The specified item could not be found in the keychain.' }
    }
    expect(keychainState(absent)).toEqual({ exists: false, mdat: null })
    const present: KeychainRun = (command, args) => {
      ran.push([command, ...args].join(' '))
      return { status: 0, stdout: 'keychain: "/x/login.keychain-db"\n    "mdat"<timedate>=0x32303236313131353130313031305A00  "20261115101010Z\\000"\n', stderr: '' }
    }
    expect(keychainState(present)).toEqual({ exists: true, mdat: '20261115101010Z' })
    expect(ran).toEqual(['security find-generic-password -s copilot-cli', 'security find-generic-password -s copilot-cli'])
  })
})
