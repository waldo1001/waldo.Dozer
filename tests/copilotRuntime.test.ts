import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PINNED_COPILOT_RUNTIME_VERSION, PINNED_COPILOT_SDK_VERSION, copilotRuntimePackage, resolveCopilotRuntime } from '../src/main/copilot/runtime'

const root = resolve(__dirname, '..')

describe('copilot runtime package (slice 69a, B1)', () => {
  it('names the darwin-arm64 package and refuses every other platform', () => {
    expect(copilotRuntimePackage('darwin', 'arm64')).toBe('@github/copilot-sdk-darwin-arm64')
    expect(() => copilotRuntimePackage('darwin', 'x64')).toThrow(/Unsupported platform/)
    expect(() => copilotRuntimePackage('linux', 'arm64')).toThrow(/Unsupported platform/)
  })

  it('says Copilot runs on Apple Silicon Macs only, also on Windows', () => {
    expect(() => copilotRuntimePackage('win32', 'x64')).toThrow('Unsupported platform: win32-x64. Copilot runs on Apple Silicon Macs only.')
  })

  it('resolves the runtime inside app.asar.unpacked', () => {
    const asked: string[] = []
    const path = resolveCopilotRuntime((request) => {
      asked.push(request)
      return '/A.app/Contents/Resources/app.asar/node_modules/@github/copilot-sdk-darwin-arm64/package.json'
    }, 'darwin', 'arm64')
    expect(asked).toEqual(['@github/copilot-sdk-darwin-arm64/package.json'])
    // join: the resolver builds the path with the platform's separator.
    expect(path).toBe(
      join('/A.app/Contents/Resources/app.asar.unpacked', 'node_modules', '@github', 'copilot-sdk-darwin-arm64', 'prebuilds', 'darwin-arm64', 'copilot-runtime')
    )
  })

  it('pins both packages exactly and the constants match the installed SDK', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      optionalDependencies: Record<string, string>
    }
    expect(pkg.dependencies['@github/copilot-sdk']).toBe(PINNED_COPILOT_SDK_VERSION)
    expect(pkg.optionalDependencies['@github/copilot-sdk-darwin-arm64']).toBe(PINNED_COPILOT_SDK_VERSION)
    const sdk = JSON.parse(readFileSync(resolve(root, 'node_modules/@github/copilot-sdk/package.json'), 'utf8')) as {
      version: string
      copilotCliVersion: string
    }
    expect(PINNED_COPILOT_SDK_VERSION).toBe(sdk.version)
    expect(PINNED_COPILOT_RUNTIME_VERSION).toBe(sdk.copilotCliVersion)
  })

  it('unpacks the package from the asar and ships the licence as a resource', () => {
    const yml = readFileSync(resolve(root, 'electron-builder.yml'), 'utf8')
    expect(yml).toContain('  - node_modules/@github/copilot-sdk-darwin-arm64/**')
    expect(yml).toMatch(/extraResources:\s*\n\s+- from: resources\/licenses\s*\n\s+to: licenses/)
    const licence = resolve(root, 'resources/licenses/GitHub-Copilot-LICENSE.md')
    expect(existsSync(licence)).toBe(true)
    expect(readFileSync(licence, 'utf8')).toContain('material functionality beyond the Software itself')
  })
})
