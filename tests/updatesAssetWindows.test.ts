import { describe, expect, it } from 'vitest'
import { releaseZipName } from '../src/main/updates/asset'

describe('releaseZipName by platform (slice 118 B5)', () => {
  it('win32 x64 is the Windows zip', () => {
    expect(releaseZipName('1.2.3', 'x64', 'win32')).toBe('waldo.Claunes.Agents-1.2.3-win.zip')
  })
  it('win32 arm64 has no asset', () => {
    expect(releaseZipName('1.2.3', 'arm64', 'win32')).toBeUndefined()
  })
  it('darwin is as before', () => {
    expect(releaseZipName('1.2.3', 'x64', 'darwin')).toBe('waldo.Claunes.Agents-1.2.3-intel.zip')
    expect(releaseZipName('1.2.3', 'arm64', 'darwin')).toBe('waldo.Claunes.Agents-1.2.3.zip')
  })
  it('linux has no asset', () => {
    expect(releaseZipName('1.2.3', 'x64', 'linux')).toBeUndefined()
  })
})
