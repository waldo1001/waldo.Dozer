import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decision 85: VERSION, package.json and package-lock.json move together (scripts/bump-version.sh); release.sh and the
// release workflow refuse a mismatch, this turns it into a red test before a tag.
const root = resolve(__dirname, '..')
const json = (p: string): { version: string; packages: Record<string, { version: string }> } => JSON.parse(readFileSync(resolve(root, p), 'utf8'))

describe('version', () => {
  const version = readFileSync(resolve(root, 'VERSION'), 'utf8')

  it('VERSION is one semver line without a v', () => {
    expect(version).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+\n?$/)
  })

  it('package.json and package-lock.json carry the same version', () => {
    const v = version.trim()
    expect(json('package.json').version).toBe(v)
    const lock = json('package-lock.json')
    expect(lock.version).toBe(v)
    expect(lock.packages['']?.version).toBe(v)
  })
})
