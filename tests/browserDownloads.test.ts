import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { moveFile, safeFileName, sweepStaging, uniqueName } from '../src/main/browser/downloads'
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

const STAGING = (): string => join(dir, 'userData', 'browser-downloads')
const FINAL = (): string => join(dir, 'project', 'downloads')
const kitIn = () => createBrowserKit({ stagingRoot: STAGING(), downloadDirs: { s1: FINAL(), chat: null } })
const stagedOf = (pendingId: string, name: string): string => join(STAGING(), pendingId, name)

describe('moveFile and sweepStaging (B6.5, B6.8)', () => {
  it('links the file to its new name and removes the old name, so a name that exists is never overwritten', () => {
    const calls: string[] = []
    moveFile('/a/x', '/b/x', { link: (a, b) => void calls.push(`link ${a} ${b}`), copyFile: () => void calls.push('copy'), remove: (a) => void calls.push(`remove ${a}`) })
    expect(calls).toEqual(['link /a/x /b/x', 'remove /a/x'])
  })
  it('copies then removes the staged file when a link is not possible (EXDEV, or a disk without links)', () => {
    for (const code of ['EXDEV', 'EPERM', 'ENOTSUP']) {
      const calls: string[] = []
      moveFile('/a/x', '/b/x', {
        link: () => {
          throw Object.assign(new Error('no link'), { code })
        },
        copyFile: (a, b) => void calls.push(`copy ${a} ${b}`),
        remove: (a) => void calls.push(`remove ${a}`)
      })
      expect(calls, code).toEqual(['copy /a/x /b/x', 'remove /a/x'])
    }
  })
  it('a name that exists is an error (EEXIST) and nothing is copied or removed', () => {
    const calls: string[] = []
    expect(() =>
      moveFile('/a/x', '/b/x', {
        link: () => {
          throw Object.assign(new Error('exists'), { code: 'EEXIST' })
        },
        copyFile: () => void calls.push('copy'),
        remove: () => void calls.push('remove')
      })
    ).toThrow('exists')
    expect(calls).toEqual([])
  })
  it('on the real disk it moves a file and never overwrites one', () => {
    mkdirSync(join(dir, 'real'), { recursive: true })
    writeFileSync(join(dir, 'real', 'from.txt'), 'new')
    moveFile(join(dir, 'real', 'from.txt'), join(dir, 'real', 'to.txt'))
    expect(readFileSync(join(dir, 'real', 'to.txt'), 'utf8')).toBe('new')
    expect(existsSync(join(dir, 'real', 'from.txt'))).toBe(false)
    writeFileSync(join(dir, 'real', 'again.txt'), 'other')
    expect(() => moveFile(join(dir, 'real', 'again.txt'), join(dir, 'real', 'to.txt'))).toThrow(/EEXIST/)
    expect(readFileSync(join(dir, 'real', 'to.txt'), 'utf8')).toBe('new')
    expect(existsSync(join(dir, 'real', 'again.txt'))).toBe(true)
  })
  it('sweepStaging empties the browser-downloads folder and nothing else', () => {
    const root = join(dir, 'userData', 'browser-downloads')
    mkdirSync(join(root, 'u1'), { recursive: true })
    writeFileSync(join(root, 'u1', 'a.bin'), 'x')
    mkdirSync(join(root, 'u2'), { recursive: true })
    writeFileSync(join(dir, 'userData', 'keep.txt'), 'keep')
    sweepStaging(root)
    expect(readdirSync(root)).toEqual([])
    expect(existsSync(join(dir, 'userData', 'keep.txt'))).toBe(true)
    sweepStaging(join(dir, 'nothing-here', 'browser-downloads')) // a folder that is not there is fine
  })
  it('sweepStaging refuses a folder that is not named browser-downloads', () => {
    const other = join(dir, 'userData', 'precious')
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, 'a.txt'), 'x')
    expect(() => sweepStaging(other)).toThrow('Not a staging folder.')
    expect(existsSync(join(other, 'a.txt'))).toBe(true)
  })
})

describe('a download that waits (T26)', () => {
  it('is staged under userData, paused with its listeners in place, listed, and nothing is in the project folder', async () => {
    const { pages, viewOf, activity } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('report.bin', 1000)
    view.onDownload(item, view)
    const [pending] = pages.state('s1').downloads
    expect(pending).toMatchObject({ name: 'report.bin', site: 'files.example', bytes: 1000 })
    expect(pending!.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(item.log).toEqual(['on done', 'on updated', `setSavePath ${stagedOf(pending!.id, 'report.bin')}`, 'pause'])
    expect(existsSync(join(STAGING(), pending!.id))).toBe(true)
    expect(existsSync(join(dir, 'project'))).toBe(false)
    expect(activity()).toEqual([{ sessionId: 's1', reveal: false }])
    const result = await browserTools(pages, 's1').read_console({})
    expect(result.text.endsWith('Note: A download of report.bin is waiting for the user in the Browser tab.')).toBe(true)
  })

  it('a fast download is complete in staging while it waits, and still nothing is in the project folder', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('small.txt', 5)
    view.onDownload(item, view)
    item.write('hello')
    item.fire('done', 'completed')
    expect(pages.state('s1').downloads).toHaveLength(1)
    expect(existsSync(join(dir, 'project'))).toBe(false)
  })

  it('a size of 0 is "unknown"; a name that another waiting download holds gets (2); the oldest comes first', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    view.onDownload(new FakeDownload('a.bin', 0), view)
    const second = new FakeDownload('a.bin', 5)
    view.onDownload(second, view)
    expect(pages.state('s1').downloads.map((d) => [d.name, d.bytes])).toEqual([['a.bin', null], ['a (2).bin', 5]])
    expect(second.savePath!.endsWith('a (2).bin')).toBe(true)
  })

  it('a name that is in the project folder already gets (2)', async () => {
    const { pages, viewOf } = kitIn()
    mkdirSync(FINAL(), { recursive: true })
    writeFileSync(join(FINAL(), 'a.bin'), '')
    const view = await viewOf('s1')
    view.onDownload(new FakeDownload('a.bin', 5), view)
    expect(pages.state('s1').downloads.map((d) => d.name)).toEqual(['a (2).bin'])
  })

  it('a first download of a session in view reveals the tab', async () => {
    const { viewOf, activity } = createBrowserKit({ stagingRoot: STAGING(), downloadDirs: { s1: FINAL() }, viewed: () => true })
    const view = await viewOf('s1')
    view.onDownload(new FakeDownload(), view)
    expect(activity()).toEqual([{ sessionId: 's1', reveal: true }])
  })
})

describe('answering (T27)', () => {
  it('save resumes it and drops it from the list at once; when it is done the file moves to downloads/ and the staging folder goes', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('report.bin')
    view.onDownload(item, view)
    const pending = pages.state('s1').downloads[0]!
    pages.answerDownload('s1', pending.id, 'save')
    expect(item.log.at(-1)).toBe('resume')
    expect(pages.state('s1').downloads).toEqual([])
    expect(existsSync(join(dir, 'project'))).toBe(false) // still downloading: nothing there yet
    item.write('payload')
    item.fire('done', 'completed')
    expect(readFileSync(join(FINAL(), 'report.bin'), 'utf8')).toBe('payload')
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: Saved report.bin to downloads/report.bin.')
  })

  it('save of a download that finished while it waited moves it at once', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('small.txt', 5)
    view.onDownload(item, view)
    item.write('hello')
    item.fire('done', 'completed')
    const pending = pages.state('s1').downloads[0]!
    pages.answerDownload('s1', pending.id, 'save')
    expect(readFileSync(join(FINAL(), 'small.txt'), 'utf8')).toBe('hello')
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
    expect(pages.state('s1').downloads).toEqual([])
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: Saved small.txt to downloads/small.txt.')
  })

  it('a name taken meanwhile in the project folder gets (2) at the move, and the note says so', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('r.bin')
    view.onDownload(item, view)
    mkdirSync(FINAL(), { recursive: true })
    writeFileSync(join(FINAL(), 'r.bin'), 'older')
    item.write('newer')
    item.fire('done', 'completed')
    pages.answerDownload('s1', pages.state('s1').downloads[0]!.id, 'save')
    expect(readFileSync(join(FINAL(), 'r.bin'), 'utf8')).toBe('older')
    expect(readFileSync(join(FINAL(), 'r (2).bin'), 'utf8')).toBe('newer')
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: Saved r (2).bin to downloads/r (2).bin.')
  })

  it('refuse cancels it, drops it at once, removes the staged file and its folder, and says so', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('x.bin')
    view.onDownload(item, view)
    item.write('staged')
    const pending = pages.state('s1').downloads[0]!
    pages.answerDownload('s1', pending.id, 'refuse')
    expect(item.log.at(-1)).toBe('cancel')
    expect(pages.state('s1').downloads).toEqual([])
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
    item.fire('done', 'cancelled') // Chromium reports it after; nothing more happens
    expect(existsSync(join(dir, 'project'))).toBe(false)
    const notes = (await browserTools(pages, 's1').read_console({})).text
    expect(notes).toContain('Note: The user refused the download of x.bin.')
    expect(notes).not.toContain('Saved')
  })

  it('refuse of a download that had finished removes its staged file too', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('done.txt', 4)
    view.onDownload(item, view)
    item.write('abcd')
    item.fire('done', 'completed')
    const pending = pages.state('s1').downloads[0]!
    pages.answerDownload('s1', pending.id, 'refuse')
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
    expect(existsSync(join(dir, 'project'))).toBe(false)
  })

  it('interrupted after Save says it failed, and the staging folder goes', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('y.bin')
    view.onDownload(item, view)
    const pending = pages.state('s1').downloads[0]!
    pages.answerDownload('s1', pending.id, 'save')
    item.write('half')
    item.fire('done', 'interrupted')
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
    expect(existsSync(join(FINAL(), 'y.bin'))).toBe(false)
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of y.bin failed.')
  })

  it('a download that is cancelled or interrupted while it waits leaves the list and the staging folder', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('z.bin')
    view.onDownload(item, view)
    const pending = pages.state('s1').downloads[0]!
    item.fire('done', 'interrupted')
    expect(pages.state('s1').downloads).toEqual([])
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
  })

  it('an unknown id throws, and so does the id of a download that was already answered', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    expect(() => pages.answerDownload('s1', 'nope', 'save')).toThrow('Unknown download.')
    expect(() => pages.answerDownload('missing', 'nope', 'save')).toThrow('Unknown download.')
    view.onDownload(new FakeDownload(), view)
    const id = pages.state('s1').downloads[0]!.id
    pages.answerDownload('s1', id, 'save')
    expect(() => pages.answerDownload('s1', id, 'save')).toThrow('Unknown download.')
  })
})

describe('what goes wrong (B6.10, review of 112a)', () => {
  it('a move that fails says the download failed, removes the staged file and leaves nothing in the project folder', async () => {
    const { pages, viewOf } = createBrowserKit({
      stagingRoot: STAGING(),
      downloadDirs: { s1: FINAL() },
      fs: {
        move: () => {
          throw new Error('disk full')
        }
      }
    })
    const view = await viewOf('s1')
    const item = new FakeDownload('f.bin')
    view.onDownload(item, view)
    item.write('x')
    item.fire('done', 'completed')
    const pending = pages.state('s1').downloads[0]!
    pages.answerDownload('s1', pending.id, 'save')
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
    expect(existsSync(join(FINAL(), 'f.bin'))).toBe(false)
    expect(pages.state('s1').downloads).toEqual([])
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of f.bin failed.')
  })

  it('a name that appears between the check and the move is not overwritten: the next free name is used', async () => {
    let first = true
    const { pages, viewOf } = createBrowserKit({
      stagingRoot: STAGING(),
      downloadDirs: { s1: FINAL() },
      fs: {
        move: (from, to) => {
          if (first) {
            first = false
            writeFileSync(to, 'someone else') // the file appears just before the move
          }
          moveFile(from, to)
        }
      }
    })
    const view = await viewOf('s1')
    const item = new FakeDownload('r.bin')
    view.onDownload(item, view)
    item.write('mine')
    item.fire('done', 'completed')
    mkdirSync(FINAL(), { recursive: true })
    pages.answerDownload('s1', pages.state('s1').downloads[0]!.id, 'save')
    expect(readFileSync(join(FINAL(), 'r.bin'), 'utf8')).toBe('someone else')
    expect(readFileSync(join(FINAL(), 'r (2).bin'), 'utf8')).toBe('mine')
  })

  it('a staging folder that cannot be made cancels the download and says it failed, so Electron never saves it by itself', async () => {
    const { pages, viewOf } = createBrowserKit({
      stagingRoot: STAGING(),
      downloadDirs: { s1: FINAL() },
      fs: {
        mkdir: () => {
          throw new Error('EACCES')
        }
      }
    })
    const view = await viewOf('s1')
    const item = new FakeDownload('g.bin')
    view.onDownload(item, view)
    expect(item.log.at(-1)).toBe('cancel')
    expect(item.log.some((line) => line.startsWith('setSavePath'))).toBe(false)
    expect(pages.state('s1').downloads).toEqual([])
    expect(existsSync(join(dir, 'project'))).toBe(false)
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of g.bin failed.')
  })

  it('a pause that throws after the save path was set cancels it too', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('h.bin')
    item.pause = () => {
      throw new Error('gone')
    }
    view.onDownload(item, view)
    expect(item.log.at(-1)).toBe('cancel')
    expect(pages.state('s1').downloads).toEqual([])
    expect(readdirSync(STAGING())).toEqual([])
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of h.bin failed.')
  })
})

describe('closing the page removes what was staged (B6.8)', () => {
  it('a waiting and a saving download are cancelled and their staging folders are removed', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const waiting = new FakeDownload('w.bin')
    const saving = new FakeDownload('s.bin')
    view.onDownload(waiting, view)
    view.onDownload(saving, view)
    waiting.write('w')
    saving.write('s')
    const [first, second] = pages.state('s1').downloads
    pages.answerDownload('s1', second!.id, 'save')
    pages.close('s1')
    expect(waiting.log.at(-1)).toBe('cancel')
    expect(saving.log).toContain('cancel')
    expect(existsSync(join(STAGING(), first!.id))).toBe(false)
    expect(existsSync(join(STAGING(), second!.id))).toBe(false)
    expect(existsSync(join(dir, 'project'))).toBe(false)
    saving.fire('done', 'cancelled') // reported after the close; harmless
  })
})

describe('what is never waited for (T28)', () => {
  it('a download over 500 MB is cancelled at once, never paused, never staged', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('huge.iso', DOWNLOAD_MAX_BYTES + 1)
    view.onDownload(item, view)
    expect(item.log).toEqual(['cancel'])
    expect(pages.state('s1').downloads).toEqual([])
    expect(existsSync(STAGING())).toBe(false)
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of huge.iso was cancelled: it is larger than 500 MB.')
  })

  it('one of unknown size is cancelled as soon as an update shows more than 500 MB, and its staging folder goes', async () => {
    const { pages, viewOf } = kitIn()
    const view = await viewOf('s1')
    const item = new FakeDownload('stream.bin', 0)
    view.onDownload(item, view)
    const pending = pages.state('s1').downloads[0]!
    item.received = DOWNLOAD_MAX_BYTES
    item.fire('updated', 'progressing')
    expect(item.log).not.toContain('cancel')
    item.received = DOWNLOAD_MAX_BYTES + 1
    item.fire('updated', 'progressing')
    expect(item.log.at(-1)).toBe('cancel')
    expect(pages.state('s1').downloads).toEqual([])
    expect(existsSync(join(STAGING(), pending.id))).toBe(false)
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of stream.bin was cancelled: it is larger than 500 MB.')
  })

  it('a chat cancels every download and makes no folder, staged or final', async () => {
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
    host.views[0]!.onDownload(stranger, {} as never)
    expect(stranger.log).toEqual(['cancel'])
  })

  it('a name that is taken 999 times is cancelled with its own note', async () => {
    const { pages, viewOf } = createBrowserKit({ stagingRoot: STAGING(), downloadDirs: { s1: FINAL() }, fs: { exists: () => true } })
    const view = await viewOf('s1')
    const item = new FakeDownload('a.txt')
    view.onDownload(item, view)
    expect(item.log).toEqual(['cancel'])
    expect((await browserTools(pages, 's1').read_console({})).text).toContain('Note: The download of a.txt was cancelled: too many files with that name.')
  })
})
