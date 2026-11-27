import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PINNED_COPILOT_RUNTIME_VERSION, PINNED_COPILOT_SDK_VERSION, copilotRuntimePackage, resolveCopilotRuntime } from '../src/main/copilot/runtime'

const root = resolve(__dirname, '..')

describe('copilot runtime package (slice 69a, B1)', () => {
  it('names the package of the Mac arch (decision 1404) and refuses every other platform', () => {
    expect(copilotRuntimePackage('darwin', 'arm64')).toBe('@github/copilot-sdk-darwin-arm64')
    expect(copilotRuntimePackage('darwin', 'x64')).toBe('@github/copilot-sdk-darwin-x64')
    const unsupported: Array<[string, string]> = [['linux', 'arm64'], ['linux', 'x64'], ['win32', 'x64'], ['darwin', 'ia32']]
    for (const [platform, arch] of unsupported) {
      expect(() => copilotRuntimePackage(platform, arch)).toThrow(
        `Unsupported platform: ${platform}-${arch}. Claunes Agents runs on Macs (Apple Silicon or Intel) only.`
      )
    }
  })

  it.each([['arm64'], ['x64']])('resolves the %s runtime inside app.asar.unpacked', (arch) => {
    const asked: string[] = []
    const path = resolveCopilotRuntime((request) => {
      asked.push(request)
      return `/A.app/Contents/Resources/app.asar/node_modules/@github/copilot-sdk-darwin-${arch}/package.json`
    }, 'darwin', arch)
    expect(asked).toEqual([`@github/copilot-sdk-darwin-${arch}/package.json`])
    // join: the resolver builds the path with the platform's separator.
    expect(path).toBe(
      join('/A.app/Contents/Resources/app.asar.unpacked', 'node_modules', '@github', `copilot-sdk-darwin-${arch}`, 'prebuilds', `darwin-${arch}`, 'copilot-runtime')
    )
  })

  it('pins both packages exactly and the constants match the installed SDK', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      optionalDependencies: Record<string, string>
    }
    expect(pkg.dependencies['@github/copilot-sdk']).toBe(PINNED_COPILOT_SDK_VERSION)
    // Optional, so `npm ci` installs only the package of its own arch (decision 1404); a hard dependency broke npm ci on Intel.
    for (const arch of ['arm64', 'x64']) {
      expect(pkg.optionalDependencies[`@github/copilot-sdk-darwin-${arch}`]).toBe(PINNED_COPILOT_SDK_VERSION)
      expect(pkg.dependencies[`@github/copilot-sdk-darwin-${arch}`]).toBeUndefined()
    }
    const sdk = JSON.parse(readFileSync(resolve(root, 'node_modules/@github/copilot-sdk/package.json'), 'utf8')) as {
      version: string
      copilotCliVersion: string
    }
    expect(PINNED_COPILOT_SDK_VERSION).toBe(sdk.version)
    expect(PINNED_COPILOT_RUNTIME_VERSION).toBe(sdk.copilotCliVersion)
  })

  it('unpacks the package from the asar and ships the licence as a resource', () => {
    const yml = readFileSync(resolve(root, 'electron-builder.yml'), 'utf8')
    for (const arch of ['arm64', 'x64']) expect(yml.split('\n')).toContain(`  - node_modules/@github/copilot-sdk-darwin-${arch}/**`)
    expect(yml).toMatch(/extraResources:\s*\n\s+- from: resources\/licenses\s*\n\s+to: licenses/)
    const licence = resolve(root, 'resources/licenses/GitHub-Copilot-LICENSE.md')
    expect(existsSync(licence)).toBe(true)
    expect(readFileSync(licence, 'utf8')).toContain('material functionality beyond the Software itself')
  })
})
