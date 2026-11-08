import { describe, expect, it } from 'vitest'
import { bundledBinaryPackage, resolveBundledBinary, toUnpackedPath } from '../src/main/platform/bundledBinary'

describe('toUnpackedPath', () => {
  it('points into the unpacked folder for a packaged path', () => {
    expect(toUnpackedPath('/A.app/Contents/Resources/app.asar/node_modules/x/claude')).toBe(
      '/A.app/Contents/Resources/app.asar.unpacked/node_modules/x/claude'
    )
  })

  it('leaves a dev path alone', () => {
    expect(toUnpackedPath('/repo/node_modules/x/claude')).toBe('/repo/node_modules/x/claude')
  })

  it('does not rewrite a path that is already unpacked', () => {
    const path = '/A.app/Contents/Resources/app.asar.unpacked/x/claude'
    expect(toUnpackedPath(path)).toBe(path)
  })

  it('does not match a folder that only ends in app.asar', () => {
    const path = '/home/myapp.asar/x/claude'
    expect(toUnpackedPath(path)).toBe(path)
  })
})

describe('bundledBinaryPackage', () => {
  it('uses the Apple Silicon package', () => {
    expect(bundledBinaryPackage('darwin', 'arm64')).toBe('@anthropic-ai/claude-agent-sdk-darwin-arm64')
  })

  it('uses the Intel package', () => {
    expect(bundledBinaryPackage('darwin', 'x64')).toBe('@anthropic-ai/claude-agent-sdk-darwin-x64')
  })

  it.each([
    ['linux', 'arm64'],
    ['darwin', 'ia32']
  ])('refuses %s-%s with the Mac-only text', (platform, arch) => {
    expect(() => bundledBinaryPackage(platform, arch)).toThrow(
      new Error(`Unsupported platform: ${platform}-${arch}. Claunes Agents runs on Macs (Apple Silicon or Intel) only.`)
    )
  })
})

describe('resolveBundledBinary', () => {
  it('requests the binary inside the package and unpacks the result', () => {
    const requests: string[] = []
    const result = resolveBundledBinary(
      (request) => {
        requests.push(request)
        return '/A.app/Contents/Resources/app.asar/node_modules/pkg/claude'
      },
      'darwin',
      'arm64'
    )
    expect(requests).toEqual(['@anthropic-ai/claude-agent-sdk-darwin-arm64/claude'])
    expect(result).toBe('/A.app/Contents/Resources/app.asar.unpacked/node_modules/pkg/claude')
  })

  it('requests the x64 package for darwin-x64', () => {
    const requests: string[] = []
    resolveBundledBinary(
      (request) => {
        requests.push(request)
        return '/A.app/Contents/Resources/app.asar/node_modules/pkg/claude'
      },
      'darwin',
      'x64'
    )
    expect(requests).toEqual(['@anthropic-ai/claude-agent-sdk-darwin-x64/claude'])
  })
})
