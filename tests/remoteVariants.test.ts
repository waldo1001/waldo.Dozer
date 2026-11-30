import { mkdtempSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVariants } from '../src/main/remote/variants'
import { EXPORT_SECRETS_NOTE } from '../src/shared/archiveNotes'

// Remote access is Mac-only (slice 122 P23): POSIX modes. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'claunes-variants-'))
})
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true })
})

function make(host: (channel: string, args: unknown[]) => Promise<unknown>, picked: string | undefined) {
  const saveDialog = vi.fn(async (_name: string, _filter: { name: string; extensions: string[] }, _message?: string) => picked)
  const openDiffWindow = vi.fn()
  const variants = createVariants({ host, saveDialog, writeFile: (path, data, options) => writeFile(path, data, options), openDiffWindow })
  return { variants, saveDialog, openDiffWindow }
}

describe('variants (122e, B5.3)', () => {
  it('archive:saveExport asks the host, saves the Markdown where the dialog says', async () => {
    const target = join(tmp, 'out.md')
    const host = vi.fn(async () => '# T')
    const { variants, saveDialog } = make(host, target)
    const out = await variants['archive:saveExport']?.('12345678-aaaa-bbbb')
    expect(host).toHaveBeenCalledWith('archive:exportMarkdown', ['12345678-aaaa-bbbb'])
    expect(saveDialog).toHaveBeenCalledWith('session-12345678.md', { name: 'Markdown', extensions: ['md'] }, EXPORT_SECRETS_NOTE)
    expect(out).toEqual({ saved: true, path: target })
    expect(readFileSync(target, 'utf8')).toBe('# T')
  })

  it.skipIf(macOnly)('the export is saved private (0600) and its dialog carries the secrets note (decision 53, item 1)', async () => {
    const target = join(tmp, 'private.md')
    const { variants, saveDialog } = make(async () => '# T', target)
    await variants['archive:saveExport']?.('12345678-aaaa')
    expect(statSync(target).mode & 0o777).toBe(0o600)
    expect(saveDialog.mock.calls[0]?.[2]).toBe(EXPORT_SECRETS_NOTE)
  })

  it('a cancelled save dialog writes nothing', async () => {
    const { variants } = make(async () => '# T', undefined)
    expect(await variants['archive:saveExport']?.('12345678-aaaa')).toEqual({ saved: false, path: null })
    expect(existsSync(join(tmp, 'out.md'))).toBe(false)
  })

  it('sessions:savePicture names the file by the type of the data URL and writes the decoded bytes', async () => {
    const target = join(tmp, 'p.jpg')
    const bytes = Buffer.from([255, 216, 255, 1, 2, 3])
    const host = vi.fn(async () => ({ dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}`, bytes: 6, width: null, height: null }))
    const { variants, saveDialog } = make(host, target)
    const out = await variants['sessions:savePicture']?.('s1', 'item1')
    expect(host).toHaveBeenCalledWith('sessions:picture', ['s1', 'item1'])
    expect(saveDialog.mock.calls[0]?.[0]).toBe('picture.jpg')
    expect(out).toEqual({ saved: true, path: target })
    expect(readFileSync(target).equals(bytes)).toBe(true)
  })

  it('an unknown picture type is saved as png', async () => {
    const host = async () => ({ dataUrl: `data:image/x-odd;base64,${Buffer.from('a').toString('base64')}`, bytes: 1, width: null, height: null })
    const { variants, saveDialog } = make(host, join(tmp, 'p.png'))
    await variants['sessions:savePicture']?.('s1', 'item1')
    expect(saveDialog.mock.calls[0]?.[0]).toBe('picture.png')
  })

  it('git:openDiffWindow asks the host for the spaces and opens the local window', async () => {
    const host = vi.fn(async () => [{ path: '/r', name: 'r', branch: 'main' }])
    const { variants, openDiffWindow } = make(host, undefined)
    await variants['git:openDiffWindow']?.('/r')
    expect(host).toHaveBeenCalledWith('sessions:spaces', [])
    expect(openDiffWindow).toHaveBeenCalledWith('/r', 'r', 'main')
    await expect(variants['git:openDiffWindow']?.('/x')).rejects.toThrow('Not a space: the path is not in the Spaces list')
    expect(openDiffWindow).toHaveBeenCalledTimes(1)
  })

  it('every variant channel of the class table has a handler', async () => {
    const { variants } = make(async () => undefined, undefined)
    const { CHANNEL_LISTS } = await import('../src/shared/remoteClasses')
    expect(Object.keys(variants).sort()).toEqual([...CHANNEL_LISTS.variant].sort())
  })
})
