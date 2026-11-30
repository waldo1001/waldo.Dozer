import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickByValue } from '../src/main/remote/pickByValue'

// Remote access is Mac-only (slice 122 P23): mkfifo. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'claunes-pickbyvalue-'))
})
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true })
})

describe('pickByValue (122e, B5.2)', () => {
  it('a small file goes by value, one over 5 MiB is only named', async () => {
    const small = join(tmp, 'small.bin')
    const big = join(tmp, 'big.bin')
    const bytes = Buffer.from([0, 1, 2, 3, 250, 251, 252, 253, 254, 255])
    writeFileSync(small, bytes)
    writeFileSync(big, Buffer.alloc(5 * 1024 * 1024 + 1, 1))
    const showOpenDialog = vi.fn(async () => ({ canceled: false, filePaths: [small, big] }))
    const out = await pickByValue({ showOpenDialog })
    expect(showOpenDialog).toHaveBeenCalledWith({ properties: ['openFile', 'multiSelections'], title: 'Attach files' })
    expect(out.files).toHaveLength(1)
    expect(out.files[0]?.name).toBe('small.bin')
    expect(out.files[0]?.size).toBe(10)
    const url = out.files[0]?.dataUrl ?? ''
    expect(url.startsWith('data:application/octet-stream;base64,')).toBe(true)
    expect(Buffer.from(url.split(',')[1] ?? '', 'base64').equals(bytes)).toBe(true)
    expect(out.tooLarge).toEqual(['big.bin'])
  })

  it('a file of exactly 5 MiB still goes by value', async () => {
    const exact = join(tmp, 'exact.bin')
    writeFileSync(exact, Buffer.alloc(5 * 1024 * 1024, 7))
    const out = await pickByValue({ showOpenDialog: async () => ({ canceled: false, filePaths: [exact] }) })
    expect(out.files.map((f) => f.name)).toEqual(['exact.bin'])
    expect(out.tooLarge).toEqual([])
  })

  it.skipIf(macOnly)('a FIFO is left out and does not block the pick (item 2)', async () => {
    const fifo = join(tmp, 'pipe')
    execFileSync('/usr/bin/mkfifo', [fifo])
    const ok = join(tmp, 'ok.txt')
    writeFileSync(ok, 'x')
    const pick = pickByValue({ showOpenDialog: async () => ({ canceled: false, filePaths: [fifo, ok] }) })
    const timeout = new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 3000))
    const out = await Promise.race([pick, timeout])
    expect(out).not.toBe('hung')
    expect((out as Awaited<typeof pick>).files.map((f) => f.name)).toEqual(['ok.txt'])
  }, 10_000)

  it('a cancelled dialog gives two empty lists; a folder and a missing path are left out', async () => {
    expect(await pickByValue({ showOpenDialog: async () => ({ canceled: true, filePaths: [join(tmp, 'x')] }) })).toEqual({ files: [], tooLarge: [] })
    mkdirSync(join(tmp, 'dir'))
    const out = await pickByValue({ showOpenDialog: async () => ({ canceled: false, filePaths: [join(tmp, 'dir'), join(tmp, 'missing')] }) })
    expect(out).toEqual({ files: [], tooLarge: [] })
  })
})
