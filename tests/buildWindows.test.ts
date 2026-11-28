import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { builderArgs, buildStamp, oldBuilds, recycleCommand } from '../scripts/lib/windowsBuilds.mjs'

// Slice 117b (B5-B7): the Windows build script helpers, electron-builder.yml and the icon.
const root = resolve(__dirname, '..')
const yml = readFileSync(resolve(root, 'electron-builder.yml'), 'utf8')

describe('windowsBuilds', () => {
  it('buildStamp is local time YYYYMMDD-HHMMSS', () => {
    expect(buildStamp(new Date(2026, 10, 26, 9, 5, 7))).toBe('20261126-090507')
  })

  it('oldBuilds returns the stamp-named folders after the newest 3', () => {
    const names = ['20261126-090507', '20261125-100000', 'x', '20261124-000000', '20261126-120000']
    expect(oldBuilds(names)).toEqual(['20261124-000000'])
    expect(oldBuilds(names, 2)).toEqual(['20261125-100000', '20261124-000000'])
  })

  it('builderArgs builds the win x64 package without a native rebuild into builds\\<stamp>', () => {
    expect(builderArgs('20261126-090507')).toEqual([
      'electron-builder', '--win', '--x64', '--publish', 'never', '-c.npmRebuild=false', '-c.directories.output=builds\\20261126-090507'
    ])
  })

  it('recycleCommand sends the path to the Recycle Bin through powershell, quote doubled', () => {
    const c = recycleCommand("C:\\b\\it's")
    expect(c.file.endsWith('powershell.exe')).toBe(true)
    expect(c.args.join(' ')).toContain('SendToRecycleBin')
    expect(c.args.join(' ')).toContain("'C:\\b\\it''s'")
  })
})

describe('build-windows.mjs', () => {
  it.skipIf(process.platform === 'win32')('refuses to run off Windows with exit 2', () => {
    const r = spawnSync(process.execPath, ['scripts/build-windows.mjs'], { cwd: root, encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('build-windows: Windows only')
  })
})

describe('electron-builder.yml', () => {
  it('has the win section with dir and zip targets, the icon and the artifact name', () => {
    const win = yml.slice(yml.indexOf('\nwin:'))
    expect(win).toContain('- target: dir')
    expect(win).toContain('- target: zip')
    expect(win).toContain('icon: resources/icon.png')
    expect(win).toContain('artifactName: Claunes-Agents-${version}-win-${arch}.${ext}')
  })

  it('unpacks the win32 Claude package', () => {
    expect(yml).toContain('  - node_modules/@anthropic-ai/claude-agent-sdk-win32-x64/**')
  })

  it('leaves the mac block unchanged', () => {
    const start = yml.indexOf('\nmac:')
    const end = yml.indexOf('\nwin:')
    expect(yml.slice(start, end === -1 ? undefined : end)).toBe(`
mac:
  target: dir
  icon: resources/icon.icns
  category: public.app-category.developer-tools
  hardenedRuntime: true
  gatekeeperAssess: false
  notarize: false
  entitlements: resources/entitlements.mac.plist
  entitlementsInherit: resources/entitlements.mac.plist`)
  })
})

describe('resources/icon.png', () => {
  it('is a 512 x 512 PNG', () => {
    const file = resolve(root, 'resources/icon.png')
    expect(existsSync(file)).toBe(true)
    const b = readFileSync(file)
    expect(b.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect(b.readUInt32BE(16)).toBe(512)
    expect(b.readUInt32BE(20)).toBe(512)
  })
})
