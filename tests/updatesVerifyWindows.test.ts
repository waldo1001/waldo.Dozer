import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { judgeVersion, verifyWindowsRelease, versionProbeScript } from '../src/main/updates/verifyWindows'
import { useScratch } from './updatesHelpers'

const scratch = useScratch()
const VERSION = '0.2.3'
const ZIP = `waldo.Claunes.Agents-${VERSION}-win.zip`

function release(dir: string, sha?: string): void {
  const body = Buffer.from('zip-bytes')
  writeFileSync(join(dir, ZIP), body)
  writeFileSync(join(dir, `${ZIP}.sha256`), `${sha ?? createHash('sha256').update(body).digest('hex')}  ${ZIP}\n`)
}

type Call = { file: string; args: string[]; timeoutMs?: number }
function runner(dir: string, o: { extract?: number; exe?: boolean; probe?: string; app?: string }): { run: (file: string, args: string[], timeoutMs?: number) => Promise<{ code: number; out: string }>; calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    run: async (file, args, timeoutMs) => {
      calls.push({ file, args, timeoutMs })
      if (args.includes('-xf')) {
        if (o.exe !== false) {
          const app = o.app ?? 'Claunes Agents'
          mkdirSync(join(dir, 'x', app), { recursive: true })
          writeFileSync(join(dir, 'x', app, `${app}.exe`), '')
        }
        return { code: o.extract ?? 0, out: '' }
      }
      return { code: 0, out: o.probe ?? `{"ProductVersion":"${VERSION}"}` }
    }
  }
}

describe('verifyWindowsRelease (slice 118 B9)', () => {
  it('is ok for a correct zip, an extract and a matching version', async () => {
    const dir = scratch()
    release(dir)
    const r = runner(dir, {})
    expect(await verifyWindowsRelease(dir, VERSION, { run: r.run })).toEqual({ ok: true, app: join(dir, 'x', 'Claunes Agents') })
    expect(r.calls[0]!.args.slice(0, 2)).toEqual(['-xf', join(dir, ZIP)])
  })
  it('the unpack gets 600 s and the version probe the default', async () => {
    const dir = scratch()
    release(dir)
    const r = runner(dir, {})
    await verifyWindowsRelease(dir, VERSION, { run: r.run })
    expect(r.calls[0]!.timeoutMs).toBe(600_000)
    expect(r.calls[1]!.timeoutMs).toBeUndefined()
  })
  it('FileVersion alone is enough', async () => {
    const dir = scratch()
    release(dir)
    expect((await verifyWindowsRelease(dir, VERSION, { run: runner(dir, { probe: `{"ProductVersion":"0.2.3.0","FileVersion":"0.2.3"}` }).run })).ok).toBe(true)
  })
  it('a wrong sha is SHA-256 and runs nothing', async () => {
    const dir = scratch()
    release(dir, 'ab'.repeat(32))
    const r = runner(dir, {})
    expect(await verifyWindowsRelease(dir, VERSION, { run: r.run })).toEqual({ ok: false, check: 'SHA-256' })
    expect(r.calls).toEqual([])
  })
  it('extract exit 1 is unpack', async () => {
    const dir = scratch()
    release(dir)
    expect(await verifyWindowsRelease(dir, VERSION, { run: runner(dir, { extract: 1 }).run })).toEqual({ ok: false, check: 'unpack' })
  })
  it('extract ok but no exe is unpack', async () => {
    const dir = scratch()
    release(dir)
    expect(await verifyWindowsRelease(dir, VERSION, { run: runner(dir, { exe: false }).run })).toEqual({ ok: false, check: 'unpack' })
  })
  it('another version is version', async () => {
    const dir = scratch()
    release(dir)
    expect(await verifyWindowsRelease(dir, VERSION, { run: runner(dir, { probe: '{"ProductVersion":"0.2.4"}' }).run })).toEqual({ ok: false, check: 'version' })
  })
  it('an unparsable probe is version', async () => {
    const dir = scratch()
    release(dir)
    expect(await verifyWindowsRelease(dir, VERSION, { run: runner(dir, { probe: 'nope' }).run })).toEqual({ ok: false, check: 'version' })
  })
  it('the order is SHA-256, then unpack, then version', async () => {
    const dir = scratch()
    release(dir, 'cd'.repeat(32))
    // everything is wrong: the sha is named first
    expect(await verifyWindowsRelease(dir, VERSION, { run: runner(dir, { extract: 1, probe: '{}' }).run })).toEqual({ ok: false, check: 'SHA-256' })
    const dir2 = scratch()
    release(dir2)
    // unpack and version are both wrong: unpack is named first
    expect(await verifyWindowsRelease(dir2, VERSION, { run: runner(dir2, { extract: 1, probe: '{}' }).run })).toEqual({ ok: false, check: 'unpack' })
  })
})

describe('versionProbeScript and judgeVersion', () => {
  it('doubles quotes and uses -LiteralPath', () => {
    const s = versionProbeScript("C:\\a'b\\x\u2019.exe")
    expect(s).toContain('-LiteralPath')
    expect(s).toContain("a''b")
    expect(s).toContain('x\u2019\u2019.exe')
    expect(win32.basename("C:\\a'b\\x.exe")).toBe("x.exe")
  })
  it('judges either field', () => {
    expect(judgeVersion({ ProductVersion: '0.2.3' }, '0.2.3')).toBe(true)
    expect(judgeVersion({ FileVersion: '0.2.3' }, '0.2.3')).toBe(true)
    expect(judgeVersion({ ProductVersion: '0.2.3.0', FileVersion: '0.2.3' }, '0.2.3')).toBe(true)
    expect(judgeVersion({}, '0.2.3')).toBe(false)
    expect(judgeVersion({ ProductVersion: '0.2.4' }, '0.2.3')).toBe(false)
  })
})

describe('verifyWindowsRelease for Dozer (slice 190b)', () => {
  const DOZER_ZIP = 'waldo.Dozer-1.0.0-win.zip'
  function dozerRelease(dir: string): void {
    const body = Buffer.from('zip-bytes')
    writeFileSync(join(dir, DOZER_ZIP), body)
    writeFileSync(join(dir, `${DOZER_ZIP}.sha256`), `${createHash('sha256').update(body).digest('hex')}  ${DOZER_ZIP}\n`)
  }

  it('1.0.0 reads waldo.Dozer-1.0.0-win.zip and wants the folder Dozer with Dozer.exe', async () => {
    const dir = scratch()
    dozerRelease(dir)
    const r = runner(dir, { app: 'Dozer', probe: '{"ProductVersion":"1.0.0"}' })
    expect(await verifyWindowsRelease(dir, '1.0.0', { run: r.run })).toEqual({ ok: true, app: join(dir, 'x', 'Dozer') })
    expect(r.calls[0]!.args.slice(0, 2)).toEqual(['-xf', join(dir, DOZER_ZIP)])
    expect(r.calls[1]!.args.join(' ')).toContain('Dozer.exe')
  })

  it('a zip for 1.0.0 that holds Claunes Agents gives unpack', async () => {
    const dir = scratch()
    dozerRelease(dir)
    expect(await verifyWindowsRelease(dir, '1.0.0', { run: runner(dir, { probe: '{"ProductVersion":"1.0.0"}' }).run })).toEqual({ ok: false, check: 'unpack' })
  })
})
