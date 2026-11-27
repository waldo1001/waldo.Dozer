import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PINNED_CODEX_VERSION, codexBinaryPackage, resolveCodexBinary } from '../src/main/codex/binary'

const root = resolve(__dirname, '..')

describe('codexBinaryPackage', () => {
  it('names the darwin-arm64 package', () => {
    expect(codexBinaryPackage('darwin', 'arm64')).toBe('@openai/codex-darwin-arm64')
  })

  it('refuses every other platform', () => {
    expect(() => codexBinaryPackage('darwin', 'x64')).toThrow(/Unsupported platform/)
    expect(() => codexBinaryPackage('linux', 'arm64')).toThrow(/Unsupported platform/)
  })

  it('says Codex runs on Apple Silicon Macs only, also on Windows', () => {
    expect(() => codexBinaryPackage('win32', 'x64')).toThrow('Unsupported platform: win32-x64. Codex runs on Apple Silicon Macs only.')
  })
})

describe('resolveCodexBinary', () => {
  it('points into app.asar.unpacked and asks for the package.json', () => {
    const asked: string[] = []
    const path = resolveCodexBinary((request) => {
      asked.push(request)
      return '/A.app/Contents/Resources/app.asar/node_modules/@openai/codex-darwin-arm64/package.json'
    }, 'darwin', 'arm64')
    expect(asked).toEqual(['@openai/codex-darwin-arm64/package.json'])
    // join: the resolver builds the path with the platform's separator.
    expect(path).toBe(
      join('/A.app/Contents/Resources/app.asar.unpacked', 'node_modules', '@openai', 'codex-darwin-arm64', 'vendor', 'aarch64-apple-darwin', 'bin', 'codex')
    )
  })
})

describe('the pinned package', () => {
  it('is the exact npm alias of the spec', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    expect(pkg.optionalDependencies['@openai/codex-darwin-arm64']).toBe(`npm:@openai/codex@${PINNED_CODEX_VERSION}-darwin-arm64`)
  })

  // The darwin-only optional package is not installed on Windows or Linux.
  it.skipIf(process.platform !== 'darwin')('matches the version recorded in the installed package', () => {
    const file = resolve(root, 'node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-package.json')
    expect(existsSync(file)).toBe(true)
    expect(PINNED_CODEX_VERSION).toBe(JSON.parse(readFileSync(file, 'utf8')).version)
  })

  it('is unpacked from the asar by electron-builder', () => {
    const yml = readFileSync(resolve(root, 'electron-builder.yml'), 'utf8')
    expect(yml.split('\n')).toContain('  - node_modules/@openai/codex-darwin-arm64/**')
  })
})
