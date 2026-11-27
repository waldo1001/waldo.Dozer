import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PINNED_CODEX_VERSION, codexBinaryPackage, resolveCodexBinary } from '../src/main/codex/binary'

const root = resolve(__dirname, '..')

describe('codexBinaryPackage', () => {
  it('names the package of the Mac arch (decision 1404)', () => {
    expect(codexBinaryPackage('darwin', 'arm64')).toBe('@openai/codex-darwin-arm64')
    expect(codexBinaryPackage('darwin', 'x64')).toBe('@openai/codex-darwin-x64')
  })

  it('refuses every other platform with the decision 456 text', () => {
    const unsupported: Array<[string, string]> = [['linux', 'arm64'], ['linux', 'x64'], ['win32', 'x64'], ['darwin', 'ia32']]
    for (const [platform, arch] of unsupported) {
      expect(() => codexBinaryPackage(platform, arch)).toThrow(
        `Unsupported platform: ${platform}-${arch}. Claunes Agents runs on Macs (Apple Silicon or Intel) only.`
      )
    }
  })

})

describe('resolveCodexBinary', () => {
  it.each([
    ['arm64', 'aarch64-apple-darwin'],
    ['x64', 'x86_64-apple-darwin']
  ])('points the %s Mac into app.asar.unpacked at the %s folder', (arch, target) => {
    const asked: string[] = []
    const path = resolveCodexBinary((request) => {
      asked.push(request)
      return `/A.app/Contents/Resources/app.asar/node_modules/@openai/codex-darwin-${arch}/package.json`
    }, 'darwin', arch)
    expect(asked).toEqual([`@openai/codex-darwin-${arch}/package.json`])
    // join: the resolver builds the path with the platform's separator.
    expect(path).toBe(
      join('/A.app/Contents/Resources/app.asar.unpacked', 'node_modules', '@openai', `codex-darwin-${arch}`, 'vendor', target, 'bin', 'codex')
    )
  })
})

describe('the pinned packages', () => {
  it('are the exact npm aliases of the spec, optional so npm ci installs the own arch only (decision 1404)', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    for (const arch of ['arm64', 'x64']) {
      expect(pkg.optionalDependencies[`@openai/codex-darwin-${arch}`]).toBe(`npm:@openai/codex@${PINNED_CODEX_VERSION}-darwin-${arch}`)
      expect(pkg.dependencies[`@openai/codex-darwin-${arch}`]).toBeUndefined()
    }
  })

  // The darwin-only optional package is not installed on Windows or Linux.
  it.skipIf(process.platform !== 'darwin')('match the version recorded in the installed package of this Mac', () => {
    const target = process.arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin'
    const file = resolve(root, `node_modules/${codexBinaryPackage(process.platform, process.arch)}/vendor/${target}/codex-package.json`)
    expect(existsSync(file)).toBe(true)
    expect(PINNED_CODEX_VERSION).toBe(JSON.parse(readFileSync(file, 'utf8')).version)
  })

  it('are unpacked from the asar by electron-builder', () => {
    const yml = readFileSync(resolve(root, 'electron-builder.yml'), 'utf8')
    for (const arch of ['arm64', 'x64']) expect(yml.split('\n')).toContain(`  - node_modules/@openai/codex-darwin-${arch}/**`)
  })
})
