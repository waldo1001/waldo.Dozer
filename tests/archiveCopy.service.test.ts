import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { archiveRoots, FIXTURE_ROOT_ENV } from '../src/main/archive/copy/roots'
import { startArchiveCopy } from '../src/main/archive/copy/service'
import { append, line, makeConfigDir, setMtime, useScratch } from './archiveCopy.helpers'

const s = useScratch()

describe('archiveRoots', () => {
  it('is empty by default: no profile list, no roots', () => {
    expect(archiveRoots({})).toEqual([])
    expect(archiveRoots({ HOME: '/Users/x' })).toEqual([])
  })
  it('takes the profile store roots, the default profile included when CLAUNES_HOME is unset (slice 10)', () => {
    const profiles = () => [
      { id: 'test-d', configDir: '/Users/x/.claude', isDefault: true },
      { id: 'test-i', configDir: '/h/profiles/test-i/claude', isDefault: false }
    ]
    expect(archiveRoots({}, profiles)).toEqual([
      { profileId: 'test-d', configDir: '/Users/x/.claude' },
      { profileId: 'test-i', configDir: '/h/profiles/test-i/claude' }
    ])
    expect(archiveRoots({ CLAUNES_HOME: '/tmp/h' }, profiles)).toEqual([{ profileId: 'test-i', configDir: '/h/profiles/test-i/claude' }])
  })
  it('survives a throwing profile list', () => {
    expect(archiveRoots({}, () => { throw new Error('boom') })).toEqual([])
  })
  it('honours the fixture root only together with CLAUNES_HOME', () => {
    expect(archiveRoots({ [FIXTURE_ROOT_ENV]: '/tmp/f' })).toEqual([])
    expect(archiveRoots({ [FIXTURE_ROOT_ENV]: '/tmp/f', CLAUNES_HOME: '/tmp/h' })).toEqual([{ profileId: 'fixture', configDir: '/tmp/f' }])
  })
})

describe('startArchiveCopy', () => {
  it('writes nothing while there are no roots', async () => {
    const archive = join(s.dir(), 'svc-empty', 'archive')
    const handle = await startArchiveCopy({ roots: () => [], archiveRoot: archive })
    await handle.background
    await handle.stop()
    expect(existsSync(archive)).toBe(false)
  })

  it('imports in the background, compresses old files, then archives live appends', async () => {
    const base = join(s.dir(), 'svc')
    const cfg = makeConfigDir(base, 'cfg', 2)
    const old = join(cfg, 'projects', '-Users-test-proj', 's1.jsonl')
    setMtime(old, new Date('2026-01-01T00:00:00Z'))
    const archive = join(base, 'archive')
    const handle = await startArchiveCopy({
      roots: () => [{ profileId: 'fixture', configDir: cfg }], archiveRoot: archive, debounceMs: 60, rescanMs: 60_000
    })
    await handle.background
    const dir = join(archive, 'fixture', 'projects', '-Users-test-proj')
    expect(existsSync(join(dir, 's1.jsonl.gz'))).toBe(true)
    expect(existsSync(join(dir, 's1.jsonl'))).toBe(false)
    expect(readFileSync(join(dir, 's2.jsonl'))).toEqual(readFileSync(join(cfg, 'projects', '-Users-test-proj', 's2.jsonl')))
    expect(existsSync(join(archive, 'manifest.json'))).toBe(true)

    const live = join(cfg, 'projects', '-Users-test-proj', 's2.jsonl')
    append(live, line(77))
    await handle.watcher.ready
    await new Promise((r) => setTimeout(r, 150))
    await handle.flush()
    expect(readFileSync(join(dir, 's2.jsonl'))).toEqual(readFileSync(live))
    await handle.stop()
    expect(readdirSync(dir).filter((f) => f.includes('.tmp'))).toEqual([])
  })
})
