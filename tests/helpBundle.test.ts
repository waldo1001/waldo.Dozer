import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 152b (B2): the guide and the changelog ship in the app's resources.

describe('electron-builder.yml', () => {
  const yml = readFileSync(join(__dirname, '..', 'electron-builder.yml'), 'utf8')

  it('extraResources holds the guide folder with an *.md filter and the single changelog file', () => {
    expect(yml).toContain('  - from: docs/user\n    to: help/user\n    filter:\n      - "*.md"\n')
    expect(yml).toContain('  - from: CHANGELOG.md\n    to: help/CHANGELOG.md\n')
  })

  it('both entries come after the licenses entry, inside extraResources', () => {
    const start = yml.indexOf('extraResources:')
    const licenses = yml.indexOf('  - from: resources/licenses', start)
    const guide = yml.indexOf('  - from: docs/user', start)
    const log = yml.indexOf('  - from: CHANGELOG.md', start)
    const mac = yml.indexOf('\nmac:', start)
    expect(start).toBeGreaterThan(-1)
    expect(licenses).toBeGreaterThan(start)
    expect(guide).toBeGreaterThan(licenses)
    expect(log).toBeGreaterThan(guide)
    expect(mac).toBeGreaterThan(log)
  })
})
