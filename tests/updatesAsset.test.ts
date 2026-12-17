import { describe, expect, it } from 'vitest'
import { releaseZipName } from '../src/main/updates/asset'

describe('releaseZipName', () => {
  it('arm64 keeps the unsuffixed name', () => {
    expect(releaseZipName('0.2.3', 'arm64', 'darwin')).toBe('waldo.Claunes.Agents-0.2.3.zip')
  })
  it('x64 -> -intel', () => {
    expect(releaseZipName('0.2.3', 'x64', 'darwin')).toBe('waldo.Claunes.Agents-0.2.3-intel.zip')
  })
  it('any other arch has no name', () => {
    expect(releaseZipName('0.2.3', 'ia32', 'darwin')).toBeUndefined()
  })
})
