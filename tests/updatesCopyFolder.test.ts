import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { copyFolder } from '../src/main/updates/copyFolder'

/** A minimal valid asar archive (pickle header + JSON + data), so Electron's patched fs takes it for an archive. */
function asar(): Buffer {
  const json = Buffer.from(JSON.stringify({ files: { 'a.txt': { size: 2, offset: '0' } } }))
  const padded = Math.ceil(json.length / 4) * 4
  const head = Buffer.alloc(16 + padded)
  head.writeUInt32LE(4, 0)
  head.writeUInt32LE(8 + padded, 4)
  head.writeUInt32LE(4 + padded, 8)
  head.writeUInt32LE(json.length, 12)
  json.copy(head, 16)
  return Buffer.concat([head, Buffer.from('hi')])
}

/** Electron's asar patch catches even a write of a new `*.asar` path: the fixture uses the unpatched fs. */
const fs = (process.getBuiltinModule('original-fs') as typeof nodeFs | undefined) ?? nodeFs
const { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } = fs

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('copyFolder (Windows stage copy)', () => {
  it('copies a folder holding resources/app.asar as a plain file, byte for byte', async () => {
    const root = mkdtempSync(join(tmpdir(), 'claunes-copy-'))
    dirs.push(root)
    const from = join(root, 'from')
    mkdirSync(join(from, 'resources'), { recursive: true })
    writeFileSync(join(from, 'resources', 'app.asar'), asar())
    writeFileSync(join(from, 'Claunes Agents.exe'), 'exe')
    const to = join(root, 'to')
    await copyFolder(from, to)
    expect(statSync(join(to, 'resources', 'app.asar')).isFile()).toBe(true)
    expect(readFileSync(join(to, 'resources', 'app.asar')).equals(asar())).toBe(true)
    expect(readFileSync(join(to, 'Claunes Agents.exe'), 'utf8')).toBe('exe')
  })
})
