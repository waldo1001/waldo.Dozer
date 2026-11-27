import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadRepo, nextParts, validate } from '../scripts/lib/sliceQueue.mjs'

// Decision D1: every open spec on main carries the frontmatter block the dev loop reads; this validates the real docs/slices.
const SLICES = resolve(__dirname, '../docs/slices')
const repo = loadRepo(SLICES)

describe('real docs/slices', () => {
  it('validates with no errors', () => {
    expect(validate(repo)).toEqual([])
  })

  it('every spec with a row that is not done has frontmatter', () => {
    const open = repo.noFrontmatter.filter((file) => {
      const slice = /^\d+/.exec(file)?.[0]
      return repo.status.some((r) => /^\d+/.exec(r.id)?.[0] === slice && r.state !== 'done')
    })
    expect(open).toEqual([])
  })

  it('nextParts on the real repo starts only runnable parts and never a blocked one', () => {
    const { start } = nextParts(repo, { running: [], limit: 4 })
    const runnable = new Set(repo.status.filter((r) => r.state === 'todo' || r.state === 'ready').map((r) => r.id))
    const blocked = new Set(repo.status.filter((r) => r.state === 'blocked').map((r) => r.id))
    for (const id of start) {
      expect(runnable.has(id)).toBe(true)
      expect(blocked.has(id)).toBe(false)
    }
  })
})
