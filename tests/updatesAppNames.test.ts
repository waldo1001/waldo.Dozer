import { describe, expect, it } from 'vitest'
import { namesFor } from '../src/main/updates/appNames'
import { releaseZipName } from '../src/main/updates/asset'

describe('namesFor (slice 190b)', () => {
  it('a major version below 1 is Claunes Agents', () => {
    expect(namesFor('0.31.0')).toEqual({ app: 'Claunes Agents', bundleId: 'be.waldo.claunes.agents', zipStem: 'waldo.Claunes.Agents' })
    expect(namesFor('0.99.99').app).toBe('Claunes Agents')
  })

  it('a major version of 1 or higher is Dozer', () => {
    expect(namesFor('1.0.0')).toEqual({ app: 'Dozer', bundleId: 'be.waldo.dozer', zipStem: 'waldo.Dozer' })
    expect(namesFor('2.4.1').app).toBe('Dozer')
    expect(namesFor('10.0.0').app).toBe('Dozer')
  })

  it('anything that is not X.Y.Z stays Claunes Agents', () => {
    for (const version of ['', 'nightly', 'v1.0.0', '1.0', '-1.0.0']) expect(namesFor(version).app, version).toBe('Claunes Agents')
  })
})

describe('releaseZipName follows the names (slice 190b)', () => {
  it('names the Dozer zips for 1.0.0 and the Claunes Agents zips below it', () => {
    expect(releaseZipName('1.0.0', 'x64', 'darwin')).toBe('waldo.Dozer-1.0.0-intel.zip')
    expect(releaseZipName('1.0.0', 'arm64', 'darwin')).toBe('waldo.Dozer-1.0.0.zip')
    expect(releaseZipName('1.0.0', 'x64', 'win32')).toBe('waldo.Dozer-1.0.0-win.zip')
    expect(releaseZipName('0.31.0', 'x64', 'darwin')).toBe('waldo.Claunes.Agents-0.31.0-intel.zip')
    expect(releaseZipName('0.31.0', 'x64', 'win32')).toBe('waldo.Claunes.Agents-0.31.0-win.zip')
  })
})
