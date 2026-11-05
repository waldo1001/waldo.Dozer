import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyLinks, inspectPath, planLinks } from '../src/main/profiles/links'

let root: string
let source: string
let config: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-links-')))
  source = join(root, 'source')
  config = join(root, 'config')
  mkdirSync(join(source, 'skills'), { recursive: true })
  writeFileSync(join(source, 'skills', 'a.md'), 'skill')
  writeFileSync(join(source, 'CLAUDE.md'), 'rules')
  mkdirSync(config, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const run = (items: Parameters<typeof planLinks>[2], src: string | null = source) =>
  applyLinks(planLinks(config, src, items, inspectPath, (p) => readlinkSync(p)))

describe('applyLinks', () => {
  it('creates symlinks that resolve to the source', () => {
    run(['skills', 'CLAUDE.md'])
    expect(lstatSync(join(config, 'skills')).isSymbolicLink()).toBe(true)
    expect(realpathSync(join(config, 'skills'))).toBe(join(source, 'skills'))
    expect(readFileSync(join(config, 'CLAUDE.md'), 'utf8')).toBe('rules')
  })

  it('creates missing source items empty, then links them', () => {
    run(['agents', 'commands', 'settings.json', 'plugins'])
    for (const dir of ['agents', 'commands', 'plugins']) expect(lstatSync(join(source, dir)).isDirectory()).toBe(true)
    expect(JSON.parse(readFileSync(join(source, 'settings.json'), 'utf8'))).toEqual({})
    expect(realpathSync(join(config, 'agents'))).toBe(join(source, 'agents'))
  })

  it('is idempotent', () => {
    run(['skills'])
    const second = run(['skills'])
    expect(second.every((r) => r.outcome === 'kept')).toBe(true)
  })

  it('reports a conflict and keeps the real folder with its content', () => {
    mkdirSync(join(config, 'skills'))
    writeFileSync(join(config, 'skills', 'mine.md'), 'mine')
    const results = run(['skills'])
    expect(results[0]).toMatchObject({ outcome: 'conflict' })
    expect(lstatSync(join(config, 'skills')).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(config, 'skills', 'mine.md'), 'utf8')).toBe('mine')
  })

  it('unlink removes the symlink and leaves the source untouched', () => {
    run(['skills'])
    run([], null)
    expect(existsSync(join(config, 'skills'))).toBe(false)
    expect(readFileSync(join(source, 'skills', 'a.md'), 'utf8')).toBe('skill')
  })

  it('unlink on a real file does nothing and is reported', () => {
    writeFileSync(join(config, 'CLAUDE.md'), 'real')
    const results = applyLinks([{ kind: 'unlink', item: 'CLAUDE.md', path: join(config, 'CLAUDE.md') }])
    expect(results[0]).toMatchObject({ outcome: 'skipped' })
    expect(readFileSync(join(config, 'CLAUDE.md'), 'utf8')).toBe('real')
  })

  it('refuses to link over something that appeared since planning', () => {
    const actions = planLinks(config, source, ['CLAUDE.md'], inspectPath)
    writeFileSync(join(config, 'CLAUDE.md'), 'raced')
    const results = applyLinks(actions)
    expect(results[0]).toMatchObject({ outcome: 'skipped' })
    expect(readFileSync(join(config, 'CLAUDE.md'), 'utf8')).toBe('raced')
  })

  it('relinks when the share-from profile changes, without touching either source', () => {
    const other = join(root, 'other')
    mkdirSync(join(other, 'skills'), { recursive: true })
    run(['skills'])
    applyLinks(planLinks(config, other, ['skills'], inspectPath, (p) => readlinkSync(p)))
    expect(realpathSync(join(config, 'skills'))).toBe(join(other, 'skills'))
    expect(readFileSync(join(source, 'skills', 'a.md'), 'utf8')).toBe('skill')
  })

  it('treats a dangling symlink in the config dir as a symlink, not as missing', () => {
    symlinkSync(join(root, 'nowhere'), join(config, 'skills'))
    expect(inspectPath(join(config, 'skills'))).toBe('symlink')
    expect(inspectPath(join(config, 'absent'))).toBe('missing')
    expect(inspectPath(join(source, 'skills'))).toBe('real')
  })
})
