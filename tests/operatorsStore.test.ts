import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OperatorStore } from '../src/main/operators/store'
import type { Operator } from '../src/shared/contracts'

// Slice 210a (B1.1, P29): operators.json, atomic, 0600; a damaged file is set aside.

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dozer-operators-store-'))
  file = join(dir, 'operators.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const op = (id: string, over: Partial<Operator> = {}): Operator => ({
  id,
  name: `Op ${id}`,
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: `/work/${id}`,
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T09:00:00.000Z',
  removedAt: null,
  ...over
})

describe('OperatorStore', () => {
  it('lists nothing without a file; an added operator survives a new store', () => {
    const store = new OperatorStore(file)
    expect(store.list()).toEqual([])
    store.add(op('a'))
    expect(new OperatorStore(file).list()).toEqual([op('a')])
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ version: 1, operators: [{ id: 'a' }] })
  })

  it.skipIf(process.platform === 'win32')('writes the file with mode 0600 (POSIX modes)', () => {
    new OperatorStore(file).add(op('a'))
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })

  it('sets a file that does not parse aside as operators.json.broken and starts empty', () => {
    writeFileSync(file, 'not json')
    const store = new OperatorStore(file)
    expect(store.list()).toEqual([])
    expect(existsSync(`${file}.broken`)).toBe(true)
    expect(readFileSync(`${file}.broken`, 'utf8')).toBe('not json')
    expect(existsSync(file)).toBe(false)
  })

  it('overwrites an older .broken file', () => {
    writeFileSync(`${file}.broken`, 'old')
    writeFileSync(file, '{"operators": 5}')
    expect(new OperatorStore(file).list()).toEqual([])
    expect(readFileSync(`${file}.broken`, 'utf8')).toBe('{"operators": 5}')
  })

  it('keeps a removed operator in the list', () => {
    const store = new OperatorStore(file)
    store.add(op('a'))
    const patched = store.patch('a', { removedAt: '2026-12-24T10:00:00.000Z' })
    expect(patched.removedAt).toBe('2026-12-24T10:00:00.000Z')
    expect(store.list()).toHaveLength(1)
    expect(new OperatorStore(file).get('a')?.removedAt).toBe('2026-12-24T10:00:00.000Z')
  })

  it('patch of an unknown id throws', () => {
    expect(() => new OperatorStore(file).patch('nope', { name: 'x' })).toThrow('Operator not found')
  })

  it('rolls back the memory when the write fails', () => {
    const store = new OperatorStore(file, {
      writeTemp: () => {
        throw new Error('disk full')
      }
    })
    expect(() => store.add(op('a'))).toThrow('disk full')
    expect(store.list()).toEqual([])
  })
})
