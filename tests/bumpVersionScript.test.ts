import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(__dirname, '../scripts/bump-version.sh')
const dirs: string[] = []

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), 'claunes-bump-'))
  dirs.push(d)
  return d
}

function sh(cwd: string, cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr}`)
}

function run(args: string[]) {
  return spawnSync('zsh', [SCRIPT, ...args], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' } })
}

// A committed scratch repo with a minimal package.json, package-lock.json and VERSION.
function repo(): string {
  const d = scratch()
  writeFileSync(join(d, 'VERSION'), '1.2.3\n')
  writeFileSync(join(d, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.2.3' }, null, 2) + '\n')
  writeFileSync(
    join(d, 'package-lock.json'),
    JSON.stringify({ name: 'fixture', version: '1.2.3', lockfileVersion: 3, requires: true, packages: { '': { name: 'fixture', version: '1.2.3' } } }, null, 2) + '\n'
  )
  sh(d, 'git', ['init', '-q'])
  sh(d, 'git', ['add', '-A'])
  sh(d, 'git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'])
  return d
}

const read = (d: string, f: string): string => readFileSync(join(d, f), 'utf8')

// These tests run a zsh script under scripts/ (needs zsh and macOS tools); not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/bump-version.sh', () => {
  it.each(['1.2', 'v1.2.4', '1.2.x', '01.2.3 ', ''])('rejects the bad version %j with exit 2 and changes nothing', (bad) => {
    const d = repo()
    const r = run([bad, '--root', d])
    expect(r.status).toBe(2)
    expect(read(d, 'VERSION')).toBe('1.2.3\n')
    expect(JSON.parse(read(d, 'package.json')).version).toBe('1.2.3')
    expect(JSON.parse(read(d, 'package-lock.json')).version).toBe('1.2.3')
    expect(JSON.parse(read(d, 'package-lock.json')).packages[''].version).toBe('1.2.3')
  })

  it('treats --root without a value as a usage error (exit 2)', () => {
    const r = run(['1.3.0', '--root'])
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/--root needs a folder/)
  })

  it('writes VERSION, package.json and package-lock.json together', () => {
    const d = repo()
    const r = run(['1.3.0', '--root', d])
    expect(r.status).toBe(0)
    expect(read(d, 'VERSION')).toBe('1.3.0\n')
    expect(JSON.parse(read(d, 'package.json')).version).toBe('1.3.0')
    const lock = JSON.parse(read(d, 'package-lock.json'))
    expect(lock.version).toBe('1.3.0')
    expect(lock.packages[''].version).toBe('1.3.0')
    expect(r.stdout).toContain('git commit -am "Release 1.3.0"')
    expect(r.stdout).toContain('git tag v1.3.0')
  })

  it.each(['VERSION', 'package.json', 'package-lock.json'])('refuses when %s has uncommitted changes', (file) => {
    const d = repo()
    writeFileSync(join(d, file), read(d, file) + '\n')
    const before = read(d, 'VERSION')
    const r = run(['1.3.0', '--root', d])
    expect(r.status).not.toBe(0)
    expect(r.stderr).toMatch(/uncommitted/i)
    expect(read(d, 'VERSION')).toBe(before)
  })

  it('refuses a --root that is not a git repository', () => {
    const d = scratch()
    writeFileSync(join(d, 'VERSION'), '1.2.3\n')
    const r = run(['1.3.0', '--root', d])
    expect(r.status).not.toBe(0)
    expect(r.stderr).toMatch(/not a git work tree/)
    expect(read(d, 'VERSION')).toBe('1.2.3\n')
  })
})
