import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { NO_PICTURE } from '../src/main/sessions/codex/pictures'
import { isGrantedPath } from '../src/main/sessions/pickFiles'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import type { ChatEvent } from '../src/shared/contracts'
import { claudeAccount, codexAccount, codexHarness, until } from './fakes/codexHarness'

// Slice 75a, B1 to B3 (decisions 790-798): a Codex picture in the session manager, on the fake Codex. Temp folders only.
const u32 = (n: number): Buffer => Buffer.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(16), u32(16), Buffer.from([8, 6, 0, 0, 0]), u32(0), Buffer.alloc(40, 7)])
const BASE64 = 'QUJDREVGRw=='.repeat(500)

let home: string
let account: typeof codexAccount
const picturePath = (): string => join(home, 'generated_images', 'thr-1', 'fake-picture.png')
const pictureItem = (): Record<string, unknown> => ({ type: 'imageGeneration', id: 'ig-1', status: 'completed', revisedPrompt: 'A red fox', result: BASE64, savedPath: picturePath() })
const harness = (options: Parameters<typeof codexHarness>[0] = {}) =>
  codexHarness({ accounts: [account, claudeAccount], script: { picture: (input) => (input.includes('make-picture') ? pictureItem() : null) }, ...options })
const pictureEvents = (events: ChatEvent[]) => events.filter((e): e is Extract<ChatEvent, { type: 'codex_picture' }> => e.type === 'codex_picture')

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-codex-pictures-'))
  account = { ...codexAccount, configDir: home }
  mkdirSync(join(home, 'generated_images', 'thr-1'), { recursive: true })
  writeFileSync(picturePath(), PNG)
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

async function pictureSession(h = harness()) {
  const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'make-picture of a fox' })
  await until(() => h.current(s.id).status === 'idle', 'the end of the picture turn')
  return { h, s }
}

describe('a Codex picture turn', () => {
  it('shows one codex_picture with its prompt and size, and no base64 anywhere in the log', async () => {
    const { h, s } = await pictureSession()
    const log = await h.manager.loadEvents(s.id)
    const pictures = pictureEvents(log)
    expect(pictures).toEqual([{ type: 'codex_picture', itemId: 'ig-1', bytes: PNG.length, width: 16, height: 16, prompt: 'A red fox', at: expect.any(String) }])
    expect(JSON.stringify(log)).not.toContain('QUJDREVGRw')
    expect(JSON.stringify(h.emitted)).not.toContain('QUJDREVGRw')
    expect(log.filter((e) => e.type === 'notice' && /picture/i.test(e.text))).toEqual([])
  })

  it('picture() returns the data URL; an unknown item id throws', async () => {
    const { h, s } = await pictureSession()
    expect(await h.manager.picture(s.id, 'ig-1')).toEqual({ dataUrl: `data:image/png;base64,${PNG.toString('base64')}`, bytes: PNG.length, width: 16, height: 16 })
    await expect(h.manager.picture(s.id, 'nope')).rejects.toThrow('This picture is no longer available.')
    expect(NO_PICTURE).toBe('This picture is no longer available.')
  })

  it('a picture that is not on disk (any more) throws the same sentence, and the event still came', async () => {
    rmSync(picturePath())
    const { h, s } = await pictureSession()
    expect(pictureEvents(await h.manager.loadEvents(s.id))).toEqual([expect.objectContaining({ itemId: 'ig-1', bytes: 0, width: null, height: null })])
    await expect(h.manager.picture(s.id, 'ig-1')).rejects.toThrow('This picture is no longer available.')
  })

  it('a picture whose savedPath leaves generated_images (a link out) is refused', async () => {
    rmSync(picturePath())
    const target = join(home, 'auth.png')
    writeFileSync(target, PNG)
    symlinkSync(target, picturePath())
    const { h, s } = await pictureSession()
    await expect(h.manager.picture(s.id, 'ig-1')).rejects.toThrow('This picture is no longer available.')
    await expect(h.manager.pictureFile(s.id, 'ig-1')).rejects.toThrow('This picture is no longer available.')
  })

  it('pictureFile (the checked path for Reveal in Finder and Save as) names the file and its extension', async () => {
    const { h, s } = await pictureSession()
    const file = await h.manager.pictureFile(s.id, 'ig-1')
    expect(file.ext).toBe('png')
    expect(file.path.endsWith(join('generated_images', 'thr-1', 'fake-picture.png'))).toBe(true)
  })

  it('attachPicture returns a granted PickedFile that send accepts as a localImage', async () => {
    const { h, s } = await pictureSession()
    const picked = await h.manager.attachPicture(s.id, 'ig-1')
    expect(picked).toMatchObject({ name: 'fake-picture.png', size: PNG.length, kind: 'image' })
    expect(isGrantedPath(picked.path)).toBe(true)
    await h.manager.send(s.id, 'make it blue', [{ path: picked.path, name: picked.name, kind: picked.kind }])
    await until(() => h.fakes[0]!.threads.turnStarts.length === 2, 'the second turn')
    const input = h.fakes[0]!.threads.turnStarts[1]!['input'] as Array<{ type: string; path?: string }>
    expect(input.filter((i) => i.type === 'localImage')).toEqual([{ type: 'localImage', path: picked.path }])
  })

  it('attachPicture grants and returns the real path, so a later swap of the path Codex named changes nothing', async () => {
    const link = `${home}-link`
    symlinkSync(home, link) // the account's Codex home is reached through a link
    try {
      const linked = { ...codexAccount, configDir: link }
      const h = codexHarness({ accounts: [linked, claudeAccount], script: { picture: () => ({ ...pictureItem(), savedPath: join(link, 'generated_images', 'thr-1', 'fake-picture.png') }) } })
      const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'make-picture' })
      await until(() => h.current(s.id).status === 'idle', 'the picture turn')
      const picked = await h.manager.attachPicture(s.id, 'ig-1')
      expect(picked.path).toBe(realpathSync(picturePath()))
      expect(picked.path.startsWith(link)).toBe(false)
      expect(isGrantedPath(picked.path)).toBe(true)
      expect((await h.manager.pictureFile(s.id, 'ig-1')).path).toBe(realpathSync(picturePath()))
    } finally {
      rmSync(link, { force: true })
    }
  })

  it('a Claude session throws "This is not a Codex session." for all of them', async () => {
    const h = harness()
    const c = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    for (const call of [() => h.manager.picture(c.id, 'ig-1'), () => h.manager.pictureFile(c.id, 'ig-1'), () => h.manager.attachPicture(c.id, 'ig-1')]) {
      await expect(call()).rejects.toThrow('This is not a Codex session.')
    }
  })
})

describe('a reopened Codex session', () => {
  it('shows the picture of its history and serves it', async () => {
    const repository = new InMemorySessionRepository()
    const before = harness({ extra: { repository } })
    const s = await before.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => before.current(s.id).status === 'idle', 'the first turn')
    const history = [
      {
        id: 't1',
        items: [{ type: 'userMessage', id: 'u1', content: [{ type: 'text', text: 'make-picture', text_elements: [] }], startedAtMs: 1000 }, pictureItem(), { type: 'agentMessage', id: 'a1', text: 'Here it is', phase: null, completedAtMs: 2000 }]
      }
    ]
    const after = harness({ script: { history }, extra: { repository } })
    const events = await after.manager.loadEvents(s.id)
    expect(pictureEvents(events)).toEqual([{ type: 'codex_picture', itemId: 'ig-1', bytes: PNG.length, width: 16, height: 16, prompt: 'A red fox', at: expect.any(String) }])
    expect(JSON.stringify(events)).not.toContain('QUJDREVGRw')
    expect(await after.manager.picture(s.id, 'ig-1')).toMatchObject({ width: 16, height: 16, bytes: PNG.length })
    expect((await after.manager.attachPicture(s.id, 'ig-1')).name).toBe('fake-picture.png')
  })
})

describe('the dev fake Codex (smoke)', () => {
  it('make-picture only reports a savedPath in the Codex home and writes nothing there; fail-picture is a failed picture', async () => {
    rmSync(join(home, 'generated_images'), { recursive: true }) // the home of this test has no picture folder at all
    const claunesHome = mkdtempSync(join(tmpdir(), 'claunes-codex-pictures-home-'))
    try {
      const dev = createDevFakeCodex({ env: { CLAUNES_HOME: claunesHome }, slowMs: 5 })
      const h = codexHarness({ accounts: [account, claudeAccount], extra: { connectCodex: (a) => dev.connect(a) } })
      const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'make-picture please' })
      await until(() => h.current(s.id).status === 'idle', 'the picture turn')
      const events = await h.manager.loadEvents(s.id)
      expect(pictureEvents(events)).toEqual([expect.objectContaining({ prompt: 'A fake picture of a fox', bytes: 0, width: null, height: null })])
      expect(JSON.stringify(events)).not.toContain('iVBORw0KGgo')
      expect(readdirSync(home)).toEqual([]) // nothing was written into the Codex home
      await expect(h.manager.picture(s.id, pictureEvents(events)[0]!.itemId)).rejects.toThrow(NO_PICTURE)
      const thread = h.current(s.id).codexThreadId!
      mkdirSync(join(home, 'generated_images', thread), { recursive: true }) // the smoke's own setup step, as Codex itself would
      writeFileSync(join(home, 'generated_images', thread, 'fake-picture.png'), PNG)
      expect(await h.manager.picture(s.id, pictureEvents(events)[0]!.itemId)).toMatchObject({ width: 16, height: 16 })
      expect(existsSync(join(claunesHome, 'fake-codex'))).toBe(true)

      await h.manager.send(s.id, 'fail-picture now')
      await until(() => h.current(s.id).status === 'idle', 'the failing turn')
      expect((await h.manager.loadEvents(s.id)).filter((e) => e.type === 'notice' && e.level === 'warning').map((e) => (e as { text: string }).text)).toContain('Codex could not make the picture: The fake picture was refused.')
    } finally {
      rmSync(claunesHome, { recursive: true, force: true })
    }
  })
})
