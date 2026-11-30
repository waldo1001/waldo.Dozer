import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { addHost, loadHosts, removeHost, setAttached } from '../src/main/remote/hosts'
import { paths } from '../src/main/platform/paths'

// Remote access is Mac-only (slice 122 P23): POSIX modes and '/' paths. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const file = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-hosts-'))
  dirs.push(dir)
  return join(dir, 'remote-hosts.json')
}

describe('hosts file (122d, B3.1)', () => {
  it('adds a host, rejects a duplicate name without regard to case, and checks the order of errors', () => {
    const f = file()
    const list = addHost(f, '  Mini ', ' waldo@mini ')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'Mini', target: 'waldo@mini' })
    expect(list[0]!.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(() => addHost(f, 'mini', 'x@y')).toThrow('A host with this name exists.')
    expect(() => addHost(f, '  ', 'x@y')).toThrow('Enter a name.')
    expect(() => addHost(f, 'Other', '  ')).toThrow('Enter the ssh target, like waldo@macmini.')
    expect(() => addHost(f, 'Other', 'a b')).toThrow('That is not an ssh target.')
    expect(() => addHost(f, 'x'.repeat(41), 'x@y')).toThrow('The name is longer than 40 characters.')
    expect(loadHosts(f).hosts).toHaveLength(1)
  })

  it('the ninth host is refused', () => {
    const f = file()
    for (let i = 1; i <= 8; i++) addHost(f, `Host${i}`, `u@h${i}`)
    expect(() => addHost(f, 'Host9', 'u@h9')).toThrow('No more than 8 hosts.')
    expect(loadHosts(f).hosts).toHaveLength(8)
  })

  it.skipIf(macOnly)('the file is private (0600) and holds version 1', () => {
    const f = file()
    addHost(f, 'Mini', 'u@h')
    expect(statSync(f).mode & 0o777).toBe(0o600)
    const raw = JSON.parse(readFileSync(f, 'utf8')) as { version: number; attachedId: null }
    expect(raw.version).toBe(1)
    expect(raw.attachedId).toBeNull()
  })

  it.skipIf(macOnly)('setAttached is read back; removing the attached host clears it', () => {
    const f = file()
    const [first] = addHost(f, 'Mini', 'u@h')
    setAttached(f, first!.id)
    expect(loadHosts(f).attachedId).toBe(first!.id)
    expect(statSync(f).mode & 0o777).toBe(0o600)
    setAttached(f, null)
    expect(loadHosts(f).attachedId).toBeNull()
    setAttached(f, first!.id)
    expect(removeHost(f, first!.id)).toEqual([])
    expect(loadHosts(f)).toEqual({ hosts: [], attachedId: null })
  })

  it('a file that is not JSON, or has the wrong shape, loads as empty', () => {
    const f = file()
    writeFileSync(f, '{')
    expect(loadHosts(f)).toEqual({ hosts: [], attachedId: null })
    writeFileSync(f, JSON.stringify({ version: 1, hosts: [{ id: 1 }, { id: 'a', name: 'ok', target: 'u@h' }, { id: 'b', name: 'bad', target: '-oX' }], attachedId: 7 }))
    expect(loadHosts(f)).toEqual({ hosts: [{ id: 'a', name: 'ok', target: 'u@h' }], attachedId: null })
    expect(loadHosts(join(f, 'nope', 'x.json'))).toEqual({ hosts: [], attachedId: null })
  })

  it.skipIf(macOnly)('paths.remoteHostsFile lives in CLAUNES_HOME', () => {
    expect(paths.remoteHostsFile({ CLAUNES_HOME: '/tmp/h' })).toBe('/tmp/h/remote-hosts.json')
  })
})
