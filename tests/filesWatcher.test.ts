import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync } from 'node:fs'
import { createFileWatchers, type WatchHandle } from '../src/main/files/watcher'

interface Fake {
  path: string
  fire: (eventType?: string) => void
  closed: boolean
  handle: WatchHandle
}

let dir: string
let watches: Fake[]
let emitted: { sessionId: string; path: string; deleted: boolean }[]

function setup() {
  watches = []
  emitted = []
  return createFileWatchers({
    watch: (path, onEvent) => {
      const fake: Fake = { path, fire: (type = 'change') => onEvent(type), closed: false, handle: { close: () => void (fake.closed = true) } }
      watches.push(fake)
      return fake.handle
    },
    exists: (path) => existsSync(path),
    emit: (sessionId, path, deleted) => emitted.push({ sessionId, path, deleted }),
    debounceMs: 300
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  dir = mkdtempSync(join(tmpdir(), 'claunes-files-watch-'))
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

describe('file watchers (P21)', () => {
  it('debounce: two writes in 100 ms give one files:changed with the sessionId', () => {
    const file = join(dir, 'a.txt')
    writeFileSync(file, '1')
    const w = setup()
    w.watch('A', file, file)
    watches[0]!.fire()
    vi.advanceTimersByTime(100)
    watches[0]!.fire()
    vi.advanceTimersByTime(299)
    expect(emitted).toEqual([])
    vi.advanceTimersByTime(2)
    expect(emitted).toEqual([{ sessionId: 'A', path: file, deleted: false }])
  })
  it('deleted: unlink gives deleted true', () => {
    const file = join(dir, 'a.txt')
    writeFileSync(file, '1')
    const w = setup()
    w.watch('A', file, file)
    unlinkSync(file)
    watches[0]!.fire('rename')
    vi.advanceTimersByTime(301)
    expect(emitted).toEqual([{ sessionId: 'A', path: file, deleted: true }])
  })
  it('same session: a second watch closes the first', () => {
    const f1 = join(dir, '1.txt')
    const f2 = join(dir, '2.txt')
    writeFileSync(f1, '')
    writeFileSync(f2, '')
    const w = setup()
    w.watch('A', f1, f1)
    w.watch('A', f2, f2)
    expect(watches[0]!.closed).toBe(true)
    expect(watches[1]!.closed).toBe(false)
  })
  it('two sessions: a watch for B leaves A alive, and a write to A emits with sessionId A', () => {
    const f1 = join(dir, '1.txt')
    const f2 = join(dir, '2.txt')
    writeFileSync(f1, '')
    writeFileSync(f2, '')
    const w = setup()
    w.watch('A', f1, f1)
    w.watch('B', f2, f2)
    expect(watches[0]!.closed).toBe(false)
    watches[0]!.fire()
    vi.advanceTimersByTime(301)
    expect(emitted).toEqual([{ sessionId: 'A', path: f1, deleted: false }])
  })
  it('null closes the session watcher and a pending emit is dropped', () => {
    const file = join(dir, 'a.txt')
    writeFileSync(file, '')
    const w = setup()
    w.watch('A', file, file)
    watches[0]!.fire()
    w.watch('A', null, null)
    expect(watches[0]!.closed).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(emitted).toEqual([])
  })
  it('a rename that leaves the file in place re-establishes the watch', () => {
    const file = join(dir, 'a.txt')
    writeFileSync(file, '1')
    const w = setup()
    w.watch('A', file, file)
    watches[0]!.fire('rename')
    vi.advanceTimersByTime(301)
    expect(emitted).toEqual([{ sessionId: 'A', path: file, deleted: false }])
    expect(watches[0]!.closed).toBe(true)
    expect(watches).toHaveLength(2)
  })
  it('closeAll closes every watcher', () => {
    const file = join(dir, 'a.txt')
    writeFileSync(file, '')
    const w = setup()
    w.watch('A', file, file)
    w.watch('B', file, file)
    w.closeAll()
    expect(watches.every((x) => x.closed)).toBe(true)
  })
  it('a watch on a missing file is a no-op that does not throw', () => {
    const w = setup()
    expect(() => w.watch('A', join(dir, 'missing'), join(dir, 'missing'))).not.toThrow()
    expect(watches).toHaveLength(0)
  })
})
