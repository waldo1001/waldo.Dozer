import { describe, expect, it } from 'vitest'
import { decide } from '../src/main/archive/copy/copier'
import type { ManifestEntry } from '../src/main/archive/copy/manifest'

const last: ManifestEntry = {
  archivePath: '/a/x.jsonl', version: 1, bytesCopied: 100, sourceSize: 100,
  sourceMtime: '2026-01-01T00:00:00.000Z', compressed: false, copiedAt: '2026-01-01T00:00:01.000Z'
}

describe('decide', () => {
  it('first when nothing was copied', () => expect(decide(10, 'x', undefined).kind).toBe('first'))
  it('skip when size and mtime are unchanged', () => expect(decide(100, last.sourceMtime, last).kind).toBe('skip'))
  it('append when the source grew', () => expect(decide(150, '2026-01-02T00:00:00.000Z', last).kind).toBe('append'))
  it('append (to verify) when only the mtime changed at equal size', () =>
    expect(decide(100, '2026-01-02T00:00:00.000Z', last).kind).toBe('append'))
  it('new_version when the source shrank below what was copied', () =>
    expect(decide(99, '2026-01-02T00:00:00.000Z', last).kind).toBe('new_version'))
})
