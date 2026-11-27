import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFilesService, type FilesService } from '../src/main/files/service'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'

/**
 * Slice 91a (decisions 1057-1069): a folder the chat mentioned grants its subtree (the home folder and everything above it only themselves),
 * `list` goes through the grants, `read` of a folder answers `folder`, `file://` links grant like paths. Temp dirs and a FAKE home only.
 */

const NOT_PART = 'not part of this session'
let root: string
let home: string
let project: string
let merge: string

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-chatfolders-')))
  home = join(root, 'home')
  project = join(root, 'proj')
  merge = join(home, 'watch', 'merge')
  mkdirSync(join(project, 'src'), { recursive: true })
  mkdirSync(join(merge, 'sub'), { recursive: true })
  mkdirSync(join(root, 'elsewhere'))
  mkdirSync(join(home, 'sp ace'))
  writeFileSync(join(merge, 'README.md'), '# readme\n')
  writeFileSync(join(merge, 'sub', 'deep.md'), 'deep\n')
  writeFileSync(join(home, 'watch', 'other.md'), 'other\n')
  writeFileSync(join(home, 'sp ace', 'r.md'), 'spaced\n')
  writeFileSync(join(root, 'elsewhere', 'x.md'), 'elsewhere\n')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const assistant = (text: string): ChatEvent => ({ type: 'assistant_message', messageId: 'm', blocks: [{ type: 'text', text }], model: 'm', at: '2026-11-20T00:00:00.000Z' })

function service(text: string | null): FilesService {
  const summary = { id: 's1', projectPath: project } as SessionSummary
  return createFilesService({
    manager: { list: () => [summary], loadEvents: async () => (text === null ? [] : [assistant(text)]) },
    accounts: () => [],
    home,
    claunesHome: join(root, 'claunes'),
    shell: { openPath: async () => '', showItemInFolder: () => undefined },
    fs: nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
}

describe('a mentioned folder grants its subtree', () => {
  const mention = () => service(`see \`${merge}/\``)

  it('list answers the folder', async () => {
    expect((await mention().list('s1', merge)).entries.map((e) => e.name)).toEqual(['sub', 'README.md'])
  })
  it('a file below it reads, as outside the project', async () => {
    expect(await mention().read('s1', join(merge, 'sub', 'deep.md'))).toMatchObject({ kind: 'text', outsideProject: true })
  })
  it('read of the folder answers kind none, reason folder', async () => {
    expect(await mention().read('s1', merge)).toMatchObject({ kind: 'none', reason: 'folder' })
  })
  it('a sibling that was not mentioned is not part of the session', async () => {
    await expect(mention().read('s1', join(home, 'watch', 'other.md'))).rejects.toThrow(NOT_PART)
  })
  it('read of a project folder answers folder, inside the project', async () => {
    expect(await service(null).read('s1', join(project, 'src'))).toMatchObject({ kind: 'none', reason: 'folder', outsideProject: false })
  })
})

describe('the floor: the home folder and above grant only themselves', () => {
  it('mentioning the home folder lists it but opens nothing below it', async () => {
    const svc = service(`see \`${home}\``)
    await expect(svc.list('s1', home)).resolves.toBeDefined()
    await expect(svc.read('s1', join(merge, 'README.md'))).rejects.toThrow(NOT_PART)
  })
  it('mentioning a folder above the home folder opens nothing below it', async () => {
    const svc = service(`see \`${root}\``)
    await expect(svc.read('s1', join(home, 'watch', 'other.md'))).rejects.toThrow(NOT_PART)
  })
})

describe('decision 136 and links still win below a grant root', () => {
  it('a .credentials.json is refused, and listed as locked', async () => {
    const token = join(merge, '.credentials.json')
    writeFileSync(token, 'TOKEN\n')
    try {
      const svc = service(`see \`${merge}/\``)
      await expect(svc.read('s1', token)).rejects.toThrow(NOT_PART)
      const listing = await svc.list('s1', merge)
      expect(listing.entries.find((e) => e.name === '.credentials.json')?.locked).toBe(true)
    } finally {
      rmSync(token, { force: true })
    }
  })
  it('a link out of the folder is judged by its target', async () => {
    const link = join(merge, 'out')
    symlinkSync(join(root, 'elsewhere', 'x.md'), link)
    try {
      await expect(service(`see \`${merge}/\``).read('s1', link)).rejects.toThrow(NOT_PART)
    } finally {
      rmSync(link, { force: true })
    }
  })
})

describe('file:// links and the environment', () => {
  it('a file:// link target grants its file, spaces decoded', async () => {
    const target = join(home, 'sp ace', 'r.md')
    const svc = service(`[r](${process.platform === 'win32' ? pathToFileURL(target).href : `file://${encodeURI(target)}`})`)
    expect(await svc.read('s1', target)).toMatchObject({ kind: 'text' })
  })
  it('environment carries the home folder', async () => {
    expect(await service(null).environment('s1')).toMatchObject({ home })
  })
})
