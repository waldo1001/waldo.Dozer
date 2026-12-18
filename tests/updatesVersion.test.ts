import { mkdirSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useScratch } from './updatesHelpers'
import { APP_TARGET, isNewer, tagVersion, updateSeams, updatesAllowed, UPDATE_REPO, UPDATE_TEAM } from '../src/main/updates/version'

describe('constants', () => {
  it('name the repo, the team and the target', () => {
    expect(UPDATE_REPO).toBe('waldo1001/waldo.Dozer')
    expect(UPDATE_TEAM).toBe('92A2K3Q7NH')
    expect(APP_TARGET).toBe('/Applications/Dozer.app')
  })
})

describe('isNewer', () => {
  it.each([
    ['0.7.3', '0.7.2'],
    ['0.10.0', '0.9.9'],
    ['1.0.0', '0.99.99']
  ])('%s is newer than %s', (a, b) => expect(isNewer(a, b)).toBe(true))
  it.each([
    ['0.7.2', '0.7.2'],
    ['0.7.1', '0.7.2'],
    ['0.7.3-beta', '0.7.2'],
    ['0.7.3', '0.7'],
    ['', '0.7.2']
  ])('%s is not newer than %s', (a, b) => expect(isNewer(a, b)).toBe(false))
})

describe('tagVersion', () => {
  it('reads vX.Y.Z only', () => {
    expect(tagVersion('v0.7.3')).toBe('0.7.3')
    expect(tagVersion('0.7.3')).toBeNull()
    expect(tagVersion('v0.7')).toBeNull()
    expect(tagVersion('v0.7.3-beta')).toBeNull()
  })
})

describe('updatesAllowed', () => {
  const exe = '/Applications/Dozer.app/Contents/MacOS/Dozer'
  it('is true for the packaged copy in /Applications', () => {
    expect(updatesAllowed({ isPackaged: true, exePath: exe, env: {}, platform: 'darwin' })).toBe(true)
  })
  it('is false when not packaged, for a builds/ path and for a test copy', () => {
    expect(updatesAllowed({ isPackaged: false, exePath: exe, env: {}, platform: 'darwin' })).toBe(false)
    expect(updatesAllowed({ isPackaged: true, exePath: '/x/builds/20261107/Claunes Agents.app/Contents/MacOS/Claunes Agents', env: {}, platform: 'darwin' })).toBe(false)
    expect(updatesAllowed({ isPackaged: true, exePath: exe, env: { DOZER_TEST_COPY: '1' }, platform: 'darwin' })).toBe(false)
    expect(updatesAllowed({ isPackaged: true, exePath: exe, env: { DOZER_FAKE_SDK: '1' }, platform: 'darwin' })).toBe(false)
  })
})

const scratch = useScratch()
// updateSeams honours only a POSIX target (it starts with '/'); the updater is macOS-only until slice 118, so a scratch target on Windows is refused.
const posixTarget = it.skipIf(process.platform === 'win32')

describe('updateSeams', () => {
  const home = homedir()
  const all = {
    DOZER_UPDATE_GH: '/s/bin/gh',
    DOZER_UPDATE_TEAM: 'not set',
    DOZER_UPDATE_SKIP_GATEKEEPER: '1',
    DOZER_UPDATE_NO_OPEN: '1',
    DOZER_UPDATE_FIRST_MS: '2000',
    DOZER_UPDATE_VERSION: '0.7.2'
  }
  const targetIn = (folder: string): string => join(folder, 'Claunes Agents.app')

  it('ignores every seam without a test copy', () => {
    expect(updateSeams({ ...all, DOZER_UPDATE_TARGET: targetIn(scratch()) }, home, 'darwin')).toEqual({ skipGatekeeper: false, noOpen: false })
  })
  it('ignores every seam with no target, or a target in /Applications or ~/Applications', () => {
    const base = { ...all, DOZER_TEST_COPY: '1' }
    expect(updateSeams(base, home, 'darwin')).toEqual({ skipGatekeeper: false, noOpen: false })
    expect(updateSeams({ ...base, DOZER_UPDATE_TARGET: '/Applications/Dozer.app' }, home, 'darwin')).toEqual({ skipGatekeeper: false, noOpen: false })
    expect(updateSeams({ ...base, DOZER_UPDATE_TARGET: `${home}/Applications/Dozer.app` }, home, 'darwin')).toEqual({ skipGatekeeper: false, noOpen: false })
    expect(updateSeams({ ...base, DOZER_FAKE_SDK: '1', DOZER_TEST_COPY: undefined, DOZER_UPDATE_TARGET: '/Applications/Dozer.app/' }, home, 'darwin')).toEqual({ skipGatekeeper: false, noOpen: false })
  })
  posixTarget('honours all of them for a test copy with a scratch target', () => {
    const scratchTarget = targetIn(scratch())
    expect(updateSeams({ ...all, DOZER_TEST_COPY: '1', DOZER_UPDATE_TARGET: scratchTarget }, home, 'darwin')).toEqual({
      target: scratchTarget,
      gh: '/s/bin/gh',
      team: 'not set',
      skipGatekeeper: true,
      noOpen: true,
      firstMs: 2000,
      version: '0.7.2'
    })
  })
  posixTarget('drops an unusable first-check delay or version', () => {
    const scratchTarget = targetIn(scratch())
    const s = updateSeams({ DOZER_TEST_COPY: '1', DOZER_UPDATE_TARGET: scratchTarget, DOZER_UPDATE_FIRST_MS: 'soon', DOZER_UPDATE_VERSION: 'x' }, home, 'darwin')
    expect(s.firstMs).toBeUndefined()
    expect(s.version).toBeUndefined()
    expect(s.target).toBe(scratchTarget)
  })

  describe('a folder that is /Applications under another name (same device and inode)', () => {
    const none = { skipGatekeeper: false, noOpen: false }
    const env = (target: string) => ({ ...all, DOZER_TEST_COPY: '1', DOZER_UPDATE_TARGET: target })

    it('refuses /applications and /System/Volumes/Data/Applications (only stat of the real folder)', () => {
      expect(updateSeams(env('/applications/Dozer.app'), home, 'darwin')).toEqual(none)
      expect(updateSeams(env('/System/Volumes/Data/Applications/Dozer.app'), home, 'darwin')).toEqual(none)
    })
    it('refuses a target whose parent folder does not exist', () => {
      expect(updateSeams(env(targetIn(join(scratch(), 'missing'))), home, 'darwin')).toEqual(none)
    })
    posixTarget('refuses a target below a symbolic link, also one to a harmless folder', () => {
      const root = scratch()
      mkdirSync(join(root, 'real'))
      symlinkSync(join(root, 'real'), join(root, 'link'))
      expect(updateSeams(env(targetIn(join(root, 'link'))), home, 'darwin')).toEqual(none)
      expect(updateSeams(env(targetIn(join(root, 'real'))), home, 'darwin').target).toBe(targetIn(join(root, 'real')))
    })
    posixTarget('refuses the folder a scratch ~/Applications points to, through the link and by its own name', () => {
      const root = scratch()
      const stand = join(root, 'stand-in')
      const fakeHome = join(root, 'home')
      mkdirSync(stand)
      mkdirSync(fakeHome)
      symlinkSync(stand, join(fakeHome, 'Applications'))
      expect(updateSeams(env(targetIn(join(fakeHome, 'Applications'))), fakeHome, 'darwin')).toEqual(none)
      expect(updateSeams(env(targetIn(stand)), fakeHome, 'darwin')).toEqual(none)
      // The same scratch folder is fine when it is not anybody's Applications.
      expect(updateSeams(env(targetIn(stand)), join(root, 'elsewhere'), 'darwin').target).toBe(targetIn(stand))
    })
  })
})
