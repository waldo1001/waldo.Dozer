import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

// Slice 53c, B19: sign-app.mjs mirrors the options electron-builder 26.18.0 gives @electron/osx-sign for this repo's mac config
// (probe P-3 in docs/SDK-FACTS.md). Importing it must not sign anything.
const SCRIPT = resolve(__dirname, '../scripts/sign-app.mjs')
const load = (): Promise<{ signOptions: (app: string, identity: string) => Record<string, any> }> => import(pathToFileURL(SCRIPT).href)

const ID = 'Developer ID Application: T (ABC)'

describe('sign-app.mjs signOptions', () => {
  it('names the app, the identity, the platform and the type', async () => {
    const o = (await load()).signOptions('/x/A.app', ID)
    expect(o.app).toBe('/x/A.app')
    expect(o.identity).toBe(ID)
    expect(o.platform).toBe('darwin')
    expect(o.type).toBe('distribution')
    expect(o.identityValidation).toBe(false)
    expect(o.preAutoEntitlements).toBe(false)
  })

  it('hardens every file and uses the entitlements plist of resources/', async () => {
    const o = (await load()).signOptions('/x/A.app', ID)
    const f = o.optionsForFile('/x/A.app/Contents/MacOS/A')
    expect(f.hardenedRuntime).toBe(true)
    expect(f.entitlements).toMatch(/resources[\\/]entitlements\.mac\.plist$/)
    expect(o.optionsForFile('/x/A.app').entitlements).toMatch(/resources[\\/]entitlements\.mac\.plist$/)
    expect(f.additionalArguments).toEqual([])
    expect(f.timestamp).toBeUndefined()
  })

  it('ignores kexts and the plug-ins folder like electron-builder', async () => {
    const o = (await load()).signOptions('/x/A.app', ID)
    expect(o.ignore('/x/A.app/Contents/PlugIns/p.appex')).toBe(true)
    expect(o.ignore('/x/A.app/Contents/Resources/a.kext')).toBe(true)
    expect(o.ignore('/x/A.app/Contents/MacOS/A')).toBe(false)
  })
})

describe('sign-app.mjs import', () => {
  it('does not sign when imported', async () => {
    // A signAsync call with no arguments would exit 1 or throw; importing twice must just resolve.
    await expect(load()).resolves.toHaveProperty('signOptions')
  })
})
