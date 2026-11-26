import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { safeFileName, uniqueName } from '../src/main/browser/downloads'
import { browserTools } from '../src/main/browser/tools'
import { DOWNLOAD_MAX_BYTES } from '../src/shared/browser'
import { FakeDownload, createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 112a, B6: the file name rules and the download that waits for the user.

describe('safeFileName and uniqueName (T25)', () => {
  it('keeps the base name, makes separators, colons and control characters underscores', () => {
    expect(safeFileName('../../a:b.txt')).toBe('a_b.txt')
    expect(safeFileName('..\\..\\evil.exe')).toBe('evil.exe')
    expect(safeFileName('a\u0000b\u001fc.txt')).toBe('a_b_c.txt')
    expect(safeFileName('report.pdf')).toBe('report.pdf')
  })
  it('a leading dot becomes an underscore; empty gives download', () => {
    expect(safeFileName('.env')).toBe('_env')
    expect(safeFileName('..')).toBe('_.')
    expect(safeFileName('')).toBe('download')
    expect(safeFileName('/')).toBe('download')
  })
  it('is cut at 200 characters and keeps the extension', () => {
    const name = safeFileName(`${'a'.repeat(300)}.pdf`)
    expect(name).toHaveLength(200)
    expect(name.endsWith('.pdf')).toBe(true)
    expect(safeFileName('b'.repeat(250))).toHaveLength(200)
  })
  it('uniqueName adds (2), (3) before the extension', () => {
    expect(uniqueName('a.txt', () => false)).toBe('a.txt')
    expect(uniqueName('a.txt', (n) => n === 'a.txt')).toBe('a (2).txt')
    expect(uniqueName('a.txt', (n) => n === 'a.txt' || n === 'a (2).txt')).toBe('a (3).txt')
    expect(uniqueName('noext', (n) => n === 'noext')).toBe('noext (2)')
  })
  it('gives up after (999)', () => {
    expect(uniqueName('a.txt', (n) => n !== 'a (999).txt')).toBe('a (999).txt')
    expect(uniqueName('a.txt', () => true)).toBeNull()
  })
})

let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-browser-dl-')))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const kitIn = () => createBrowserKit({ downloadDirs: { s1: join(dir, 'downloads'), chat: null } })

describe('a download that waits (T26)', () => {
  it('is named, paused with its listeners in place, listed, and the model is told', async () => {
    const { pages, viewOf, activity } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('report.bin', 1000)
    view.onDownload(item, view)
    expect(item.log).toEqual(['on done', 'on updated', `setSavePath ${join(dir, 'downloads', 'report.bin')}`, 'pause'])
    expect(existsSync(join(dir, 'downloads'))).toBe(true)
    const [pending] = pages.state('s1').downloads
    expect(pending).toMatchObject({ name: 'report.bin', site: 'files.example', bytes: 1000 })
    expect(pending!.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(activity()).toEqual([{ sessionId: 's1', reveal: false }])
    const result = await browserTools(pages, 's1').read_console({})
    expect(result.text.endsWith('Note: A download of report.bin is waiting for the user in the Browser tab.')).toBe(true)
  })

  it('a size of 0 is "unknown"; an existing name gets (2); the oldest comes first', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const first = new FakeDownload('a.bin', 0)
    view.onDownload(first, view)
    writeFileSync(join(dir, 'downloads', 'a.bin'), '')
    const second = new FakeDownload('a.bin', 5)
    view.onDownload(second, view)
    expect(second.log).toContain(`setSavePath ${join(dir, 'downloads', 'a (2).bin')}`)
    expect(pages.state('s1').downloads.map((d) => [d.name, d.bytes])).toEqual([['a.bin', null], ['a (2).bin', 5]])
  })

  it('a first download of a session in view reveals the tab', async () => {
    const { viewOf, activity } = createBrowserKit({ downloadDirs: { s1: join(dir, 'downloads') }, viewed: () => true })
    const view = await viewOf('s1')
    view.onDownload(new FakeDownload(), view)
    expect(activity()).toEqual([{ sessionId: 's1', reveal: true }])
  })
})

describe('answering (T27)', () => {
  it('save resumes it; done completed removes it and says where it went', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload()
    view.onDownload(item, view)
    pages.answerDownload('s1', pages.state('s1').downloads[0]!.id, 'save')
    expect(item.log.at(-1)).toBe('resume')
    item.fire('done', 'completed')
    expect(pages.state('s1').downloads).toEqual([])
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: Saved report.bin to downloads/report.bin.')
  })

  it('refuse cancels it with a note; cancelled adds none; interrupted says it failed', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const tools = browserTools(pages, 's1')
    const refused = new FakeDownload('x.bin')
    view.onDownload(refused, view)
    pages.answerDownload('s1', pages.state('s1').downloads[0]!.id, 'refuse')
    expect(refused.log.at(-1)).toBe('cancel')
    refused.fire('done', 'cancelled')
    expect(pages.state('s1').downloads).toEqual([])
    const refusedNotes = (await tools.read_console({})).text
    expect(refusedNotes).toContain('Note: The user refused the download of x.bin.')
    expect(refusedNotes).not.toContain('Saved')
    const broken = new FakeDownload('y.bin')
    view.onDownload(broken, view)
    await tools.read_console({}) // drains the waiting note
    pages.answerDownload('s1', pages.state('s1').downloads[0]!.id, 'save')
    broken.fire('done', 'interrupted')
    expect((await tools.read_console({})).text).toContain('Note: The download of y.bin failed.')
  })

  it('an unknown id throws', async () => {
    const { pages, viewOf } = kitIn()
    await viewOf('s1')
    expect(() => pages.answerDownload('s1', 'nope', 'save')).toThrow('Unknown download.')
    expect(() => pages.answerDownload('missing', 'nope', 'save')).toThrow('Unknown download.')
  })
})

describe('what is never waited for (T28)', () => {
  it('a download over 500 MB is cancelled at once and never paused', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('huge.iso', DOWNLOAD_MAX_BYTES + 1)
    view.onDownload(item, view)
    expect(item.log).toEqual(['cancel'])
    expect(pages.state('s1').downloads).toEqual([])
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of huge.iso was cancelled: it is larger than 500 MB.')
  })

  it('one of unknown size is cancelled as soon as an update shows more than 500 MB', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('stream.bin', 0)
    view.onDownload(item, view)
    item.received = DOWNLOAD_MAX_BYTES
    item.fire('updated', 'progressing')
    expect(item.log).not.toContain('cancel')
    item.received = DOWNLOAD_MAX_BYTES + 1
    item.fire('updated', 'progressing')
    expect(item.log.at(-1)).toBe('cancel')
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of stream.bin was cancelled: it is larger than 500 MB.')
  })

  it('a chat cancels every download and makes no folder', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('chat')
    const item = new FakeDownload()
    view.onDownload(item, view)
    expect(item.log).toEqual(['cancel'])
    expect(pages.state('chat').downloads).toEqual([])
    expect(readdirSync(dir)).toEqual([])
    expect((await browserTools(pages, 'chat').read_console({})).text).toContain('Note: Downloads are not available in a chat.')
  })

  it('a download of a view that no page owns is cancelled', async () => {
    const { host, pages } = kitIn()
    await pages.ensure('s1')
    const stranger = new FakeDownload()
    host.views[0]!.onDownload(stranger, { } as never)
    expect(stranger.log).toEqual(['cancel'])
  })

  it('a name that is taken 999 times is cancelled with its own note', async () => {
    const { pages, viewOf } = createBrowserKit({ downloadDirs: { s1: join(dir, 'downloads') }, fs: { exists: () => true, mkdir: () => undefined } })
    const view = await viewOf('s1')
    const item = new FakeDownload('a.txt')
    view.onDownload(item, view)
    expect(item.log).toEqual(['cancel'])
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of a.txt was cancelled: too many files with that name.')
  })
})
