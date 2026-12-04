import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dismissBanner, helpStatus, recordRun } from '../src/main/help/versions'

// Slice 152b (B7): the version the app ran before, for the banner and for whats_new.

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-help-versions-'))
  file = join(dir, 'versions.json')
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})
const read = () => JSON.parse(readFileSync(file, 'utf8')) as unknown

describe('recordRun (B7)', () => {
  it('a first run writes current, no previous, no bannerSeen', () => {
    recordRun(file, '1.2.0')
    expect(read()).toEqual({ current: '1.2.0', previous: null, bannerSeen: null })
  })

  it('the same version writes nothing', () => {
    writeFileSync(file, JSON.stringify({ current: '1.2.0', previous: '1.1.0', bannerSeen: '1.1.0' }))
    const before = readFileSync(file, 'utf8')
    recordRun(file, '1.2.0')
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('a new version keeps the old current as previous and keeps bannerSeen', () => {
    writeFileSync(file, JSON.stringify({ current: '1.2.0', previous: null, bannerSeen: '1.2.0' }))
    recordRun(file, '1.3.0')
    expect(read()).toEqual({ current: '1.3.0', previous: '1.2.0', bannerSeen: '1.2.0' })
  })

  it('a corrupt file is replaced like a first run', () => {
    writeFileSync(file, '{not json')
    recordRun(file, '1.2.0')
    expect(read()).toEqual({ current: '1.2.0', previous: null, bannerSeen: null })
    writeFileSync(file, JSON.stringify({ current: 5 }))
    recordRun(file, '1.2.0')
    expect(read()).toEqual({ current: '1.2.0', previous: null, bannerSeen: null })
  })

  it('writes through a temp file: no stray file is left', () => {
    recordRun(file, '1.2.0')
    expect(readdirSync(dir)).toEqual(['versions.json'])
  })

  it('a write error never throws', () => {
    expect(() => recordRun(join(dir, 'missing', 'deeper', 'versions.json'), '1.2.0')).not.toThrow()
  })
})

describe('helpStatus (B7)', () => {
  const set = (v: { current: string; previous: string | null; bannerSeen: string | null }) => writeFileSync(file, JSON.stringify(v))

  it('banner is true for a newer current, an unseen banner and no test copy', () => {
    set({ current: '1.3.0', previous: '1.2.0', bannerSeen: null })
    expect(helpStatus(file, {})).toEqual({ current: '1.3.0', previous: '1.2.0', banner: true })
  })

  it('banner is false in a test copy', () => {
    set({ current: '1.3.0', previous: '1.2.0', bannerSeen: null })
    expect(helpStatus(file, { CLAUNES_TEST_COPY: '1' }).banner).toBe(false)
  })

  it('banner is false after dismissBanner, which sets bannerSeen to current', () => {
    set({ current: '1.3.0', previous: '1.2.0', bannerSeen: null })
    dismissBanner(file)
    expect(read()).toEqual({ current: '1.3.0', previous: '1.2.0', bannerSeen: '1.3.0' })
    expect(helpStatus(file, {}).banner).toBe(false)
  })

  it('banner is false for a downgrade and for a first install', () => {
    set({ current: '1.1.0', previous: '1.2.0', bannerSeen: null })
    expect(helpStatus(file, {}).banner).toBe(false)
    set({ current: '1.1.0', previous: null, bannerSeen: null })
    expect(helpStatus(file, {})).toEqual({ current: '1.1.0', previous: null, banner: false })
  })

  it('a missing or corrupt file gives no banner', () => {
    expect(helpStatus(file, {}).banner).toBe(false)
    writeFileSync(file, 'x')
    expect(helpStatus(file, {}).banner).toBe(false)
  })

  it('a new version after a dismissed one shows the banner again', () => {
    set({ current: '1.3.0', previous: '1.2.0', bannerSeen: null })
    dismissBanner(file)
    recordRun(file, '1.4.0')
    expect(helpStatus(file, {})).toEqual({ current: '1.4.0', previous: '1.3.0', banner: true })
  })
})
