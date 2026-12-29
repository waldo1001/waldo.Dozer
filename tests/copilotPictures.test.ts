import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, symlinkSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copilotReplay } from '../src/main/archive/copilotReplay'
import { toMarkdown } from '../src/main/archive/export'
import { createDevFakeCopilot, FAKE_PICTURE_PNG_BASE64 } from '../src/main/copilot/devFakeCopilot'
import { createCopilotPictures, IMAGE_TOOL, MAX_PICTURE_BASE64, unshownText, type CopilotPictureSink } from '../src/main/sessions/copilot/pictures'
import { createCopilotRunner } from '../src/main/sessions/copilot/runner'
import type { CopilotHost } from '../src/main/sessions/copilot/host'
import { historyEvents } from '../src/main/sessions/copilot/history'
import { translateCopilotEvent, type CopilotEvent } from '../src/main/sessions/copilot/translate'
import { NO_PICTURE, savePictureCopy } from '../src/main/sessions/codex/pictures'
import { isGrantedPath } from '../src/main/sessions/pickFiles'
import type { Account, ChatEvent, SessionSummary } from '../src/shared/contracts'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary as baseSummary } from './overviewHelpers'

const logged = vi.hoisted(() => [] as Array<{ level: string; scope: string; message: string; data?: Record<string, unknown> }>)
vi.mock('../src/main/platform/log', () => ({ log: (level: string, scope: string, message: string, data?: Record<string, unknown>) => void logged.push({ level, scope, message, data }) }))

// Slice 85a: the pictures a Copilot session makes. The sink, the files Dozer writes, the manager, the replay, the export and the dev fake.
// Temp folders and fakes only; no runtime, no login.
const PNG = Buffer.from(FAKE_PICTURE_PNG_BASE64, 'base64')
const PICTURE_ID = createHash('sha256').update(PNG).digest('hex')
const t = (n: number): string => `2026-11-17T10:00:${String(n % 60).padStart(2, '0')}.000Z`

let dir: string
let home: string
let before: string | undefined
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-copilot-pictures-')))
  home = join(dir, 'home')
  mkdirSync(home, { recursive: true })
  before = process.env['DOZER_HOME']
  process.env['DOZER_HOME'] = home
  logged.length = 0
})
afterEach(() => {
  if (before === undefined) delete process.env['DOZER_HOME']
  else process.env['DOZER_HOME'] = before
  // Windows can still hold a file the replay just read (ENOTEMPTY/EBUSY/EPERM); rmSync retries those, and does nothing extra when the first try works.
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 600; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

// ---- the sink ----
const ev = (type: string, data: Record<string, unknown>, n = 0): CopilotEvent => ({ type, data, timestamp: t(n) })
const userMessage = (extra: Record<string, unknown> = {}): CopilotEvent => ev('user.message', { content: 'draw', messageId: 'u1', ...extra }, 1)
const imageStart = (prompt: unknown = 'p1', toolCallId = 'tc1'): CopilotEvent => ev('tool.execution_start', { toolCallId, toolName: IMAGE_TOOL, arguments: prompt === undefined ? {} : { prompt } }, 2)
const asset = (over: Record<string, unknown> = {}): CopilotEvent => ev('session.binary_asset', { assetId: 'sha256:aaa', byteLength: PNG.length, data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png', type: 'image', ...over }, 3)
const complete = (result: Record<string, unknown>, toolCallId = 'tc1', success = true): CopilotEvent => ev('tool.execution_complete', { toolCallId, success, result }, 4)

function sink(over: { dir?: () => string | null; write?: never } = {}): { pictures: CopilotPictureSink; root: string } {
  const root = join(home, 'pictures', 'k1')
  const pictures = createCopilotPictures({ dir: over.dir ?? (() => join(root, 'sess-1')), root, now: () => new Date('2026-11-17T12:00:00.000Z'), ...(over.write ? { write: over.write } : {}) })
  return { pictures, root }
}
const feed = (pictures: CopilotPictureSink, events: CopilotEvent[]): ChatEvent[] => events.flatMap((e) => pictures.observe(e, t(9)))
const pictureEvents = (events: ChatEvent[]) => events.filter((e): e is Extract<ChatEvent, { type: 'copilot_picture' }> => e.type === 'copilot_picture')

describe('the picture sink (B2)', () => {
  it('an image asset while an image call runs is one copilot_picture with its prompt, size and id, and no base64 in any event', () => {
    const { pictures, root } = sink()
    const out = feed(pictures, [userMessage(), imageStart('p1'), asset()])
    expect(out).toEqual([{ type: 'copilot_picture', pictureId: PICTURE_ID, bytes: PNG.length, width: 16, height: 16, prompt: 'p1', at: t(9) }])
    expect(JSON.stringify(out)).not.toContain(FAKE_PICTURE_PNG_BASE64)
    expect(readFileSync(join(root, 'sess-1', `${PICTURE_ID}.png`)).equals(PNG)).toBe(true)
  })

  it('the same bytes again through the call result give no second picture (one in total)', () => {
    const { pictures } = sink()
    const out = feed(pictures, [userMessage(), imageStart(), asset(), complete({ content: 'Generated 1 image.', contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png' }] })])
    expect(pictureEvents(out)).toHaveLength(1)
  })

  it('carrier b alone: inline bytes in binaryResultsForLlm of the call result are the picture; an entry with only an assetId gives nothing', () => {
    const { pictures } = sink()
    const out = feed(pictures, [userMessage(), imageStart('p2'), complete({ content: 'done', binaryResultsForLlm: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png' }, { type: 'image', assetId: 'sha256:zzz' }, { omittedReason: 'too large' }] })])
    expect(out).toEqual([expect.objectContaining({ type: 'copilot_picture', pictureId: PICTURE_ID, prompt: 'p2', width: 16 })])
  })

  it('carrier b of a failed call, or of another call, gives nothing', () => {
    const { pictures } = sink()
    expect(feed(pictures, [userMessage(), imageStart(), complete({ contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64 }] }, 'tc1', false)])).toEqual([])
    const second = sink().pictures
    expect(feed(second, [userMessage(), imageStart(), complete({ contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64 }] }, 'other')])).toEqual([])
  })

  it('without a prompt the caption is the description, else null', () => {
    expect(pictureEvents(feed(sink().pictures, [userMessage(), imageStart(null), asset({ description: 'A red square' })]))[0]).toMatchObject({ prompt: 'A red square' })
    expect(pictureEvents(feed(sink().pictures, [userMessage(), imageStart(''), asset()]))[0]).toMatchObject({ prompt: null })
  })

  it('an asset with no image tool started, an asset of the user attachments, a resource and an asset during a bash call give nothing', () => {
    expect(feed(sink().pictures, [userMessage(), asset()])).toEqual([])
    expect(feed(sink().pictures, [userMessage({ attachments: [{ type: 'file', path: '/x.png', assetId: 'sha256:aaa' }] }), imageStart(), asset()])).toEqual([])
    expect(feed(sink().pictures, [userMessage(), imageStart(), asset({ type: 'resource' })])).toEqual([])
    const bash = ev('tool.execution_start', { toolCallId: 'b1', toolName: 'bash', arguments: { command: 'ls' } }, 2)
    expect(feed(sink().pictures, [userMessage(), bash, asset()])).toEqual([])
  })

  it('an asset met earlier (seen) is not a picture, and a new user message ends the call', () => {
    const { pictures } = sink()
    expect(feed(pictures, [userMessage(), asset({ assetId: 'sha256:old' }), imageStart(), asset({ assetId: 'sha256:old' })])).toEqual([])
    expect(feed(pictures, [userMessage(), asset({ assetId: 'sha256:new' })])).toEqual([])
  })

  it('base64 of 27,962,029 characters is refused unread: the notice, and write is not called', () => {
    const write = vi.fn()
    const { pictures } = sink({ write: write as never })
    expect(MAX_PICTURE_BASE64).toBe(27_962_028)
    const out = feed(pictures, [userMessage(), imageStart(), asset({ data: 'A'.repeat(27_962_029) })])
    expect(out).toEqual([{ type: 'notice', level: 'warning', text: 'Copilot made a picture that cannot be shown: it is larger than 20 MB.', at: t(9) }])
    expect(unshownText('x')).toBe('Copilot made a picture that cannot be shown: x.')
    expect(write).not.toHaveBeenCalled()
  })

  it('a GIF, broken base64 and nothing at all give the not-a-picture notice; no session folder gives the could-not-be-saved notice', () => {
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(30)]).toString('base64')
    const notPicture = 'Copilot made a picture that cannot be shown: it is not a PNG, JPEG or WebP picture.'
    expect(feed(sink().pictures, [userMessage(), imageStart(), asset({ data: gif })])).toEqual([{ type: 'notice', level: 'warning', text: notPicture, at: t(9) }])
    expect(feed(sink().pictures, [userMessage(), imageStart(), asset({ data: '!!!not base64!!!' })])).toEqual([{ type: 'notice', level: 'warning', text: notPicture, at: t(9) }])
    expect(feed(sink().pictures, [userMessage(), imageStart(), asset({ data: '' })])).toEqual([{ type: 'notice', level: 'warning', text: notPicture, at: t(9) }])
    expect(feed(sink({ dir: () => null }).pictures, [userMessage(), imageStart(), asset()])).toEqual([{ type: 'notice', level: 'warning', text: 'Copilot made a picture that cannot be shown: it could not be saved.', at: t(9) }])
  })

  it('a candidate refused through the asset is not tried again through the result of the same call (one notice)', () => {
    const { pictures } = sink({ dir: () => null })
    const out = feed(pictures, [userMessage(), imageStart(), asset(), complete({ contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64 }] })])
    expect(out.filter((e) => e.type === 'notice')).toHaveLength(1)
  })

  it('logs picture asset with type, mimeType, byteLength, toolName and shown, and never the data, the description or the prompt', () => {
    const { pictures } = sink()
    feed(pictures, [userMessage(), imageStart('a secret prompt'), asset({ description: 'a secret description' })])
    const lines = logged.filter((l) => l.message === 'picture asset')
    expect(lines).toEqual([{ level: 'info', scope: 'copilot', message: 'picture asset', data: { type: 'image', mimeType: 'image/png', byteLength: PNG.length, toolName: IMAGE_TOOL, shown: true } }])
    const text = JSON.stringify(logged)
    for (const secret of [FAKE_PICTURE_PNG_BASE64, 'a secret prompt', 'a secret description']) expect(text).not.toContain(secret)
  })

  it('the log also has a line for a candidate of the call result, with shown false for a duplicate', () => {
    const { pictures } = sink()
    feed(pictures, [userMessage(), imageStart(), asset(), complete({ contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png' }] })])
    const lines = logged.filter((l) => l.message === 'picture asset').map((l) => l.data?.['shown'])
    expect(lines).toEqual([true, false])
  })

  it('translateCopilotEvent gives nothing for a binary asset (B1)', () => {
    expect(translateCopilotEvent(asset(), { model: null, now: () => new Date(0) })).toEqual([])
  })

  it('historyEvents with a sink keeps the picture in its place in the order, and nothing without one', () => {
    const events = [userMessage(), imageStart(), asset(), complete({ content: 'Generated 1 image.' }), ev('assistant.message', { messageId: 'm1', content: 'Here it is.' }, 5)]
    const withSink = historyEvents(events, { model: null, pictures: sink().pictures })
    expect(withSink.map((e) => e.type)).toEqual(['user_message', 'assistant_message', 'copilot_picture', 'tool_result', 'assistant_message'])
    expect(historyEvents(events, { model: null }).map((e) => e.type)).toEqual(['user_message', 'assistant_message', 'tool_result', 'assistant_message'])
  })
})

// ---- the manager, on the dev fake ----
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/dozer-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'pk', name: 'Test-Copilot-Profile', accountId: 'k1' }), makeProfile({ id: 'pc', name: 'Test-Claude-Profile', accountId: 'c1' })]

function setup(options: { fake?: boolean } = {}) {
  const configDir = join(dir, 'accounts', 'k1', 'copilot')
  mkdirSync(configDir, { recursive: true })
  const account = { ...copilot, configDir }
  const dev = createDevFakeCopilot({ loginMs: 1, env: { DOZER_HOME: home } })
  const fake = createFakeCopilotSessions()
  const h = createHarness(profiles, [account, claude], { archiveRoot: () => join(dir, 'archive'), chatFolder: () => '/tmp/dozer-test/chat-cwd', openCopilot: options.fake ? fake.open : ((a: never) => dev.open(a)) as never })
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  return { ...h, fake, current, configDir, account }
}
const pictureDir = (copilotSessionId: string): string => join(home, 'pictures', 'k1', copilotSessionId)

async function pictureSession(h: ReturnType<typeof setup>, message = 'make-picture please', profileId = 'pk') {
  const s = await h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage: message })
  await until(() => h.current(s.id).status === 'idle' && h.current(s.id).turns === 1, 'the picture turn')
  return s
}
function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else out[full.slice(root.length)] = String(statSync(full).mtimeMs)
    }
  }
  walk(root)
  return out
}

describe('a Copilot picture turn in the manager (B3, B4, B7)', () => {
  it('make-picture shows one copilot_picture, Dozer writes the file, and picture() serves a data URL', async () => {
    const h = setup()
    const s = await pictureSession(h)
    const log = await h.manager.loadEvents(s.id)
    expect(pictureEvents(log)).toEqual([{ type: 'copilot_picture', pictureId: PICTURE_ID, bytes: PNG.length, width: 16, height: 16, prompt: 'A small red square', at: expect.any(String) }])
    expect(JSON.stringify(log)).not.toContain(FAKE_PICTURE_PNG_BASE64)
    expect(JSON.stringify(h.emitted)).not.toContain(FAKE_PICTURE_PNG_BASE64)
    const copilotSessionId = h.current(s.id).copilotSessionId!
    const file = join(pictureDir(copilotSessionId), `${PICTURE_ID}.png`)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600) // Node reports 0o666 on Windows; the private home is slice 114
    expect(await h.manager.picture(s.id, PICTURE_ID)).toEqual({ dataUrl: `data:image/png;base64,${PNG.toString('base64')}`, bytes: PNG.length, width: 16, height: 16 })
    const located = await h.manager.pictureFile(s.id, PICTURE_ID)
    expect(located).toMatchObject({ prefix: 'copilot', ext: 'png', bytes: PNG.length, root: join(home, 'pictures', 'k1') })
    expect(located.path.startsWith(join(home, 'pictures', 'k1') + sep)).toBe(true)
    expect(log.filter((e) => e.type === 'notice' && /picture/i.test(e.text))).toEqual([])
  })

  it('attachPicture returns a granted PickedFile that send accepts, and echo-attachment shows no second picture', async () => {
    const h = setup()
    const s = await pictureSession(h)
    const picked = await h.manager.attachPicture(s.id, PICTURE_ID)
    expect(picked).toMatchObject({ kind: 'image', size: PNG.length })
    expect(isGrantedPath(picked.path)).toBe(true)
    await h.manager.send(s.id, 'hello echo-attachment', [{ path: picked.path, name: picked.name, kind: picked.kind }])
    await until(() => h.current(s.id).turns === 2 && h.current(s.id).status === 'idle', 'the second turn')
    expect(pictureEvents(await h.manager.loadEvents(s.id))).toHaveLength(1)
  })

  it('an id that is not a picture id, an unknown id and a Claude session answer as the spec says', async () => {
    const h = setup()
    const s = await pictureSession(h)
    await expect(h.manager.picture(s.id, 'zz')).rejects.toThrow('This picture is no longer available.')
    await expect(h.manager.picture(s.id, 'f'.repeat(64))).rejects.toThrow('This picture is no longer available.')
    await expect(h.manager.pictureFile(s.id, '../../x')).rejects.toThrow('This picture is no longer available.')
    const c = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    for (const call of [() => h.manager.picture(c.id, 'ig-1'), () => h.manager.pictureFile(c.id, 'ig-1'), () => h.manager.attachPicture(c.id, 'ig-1')]) await expect(call()).rejects.toThrow('This is not a Codex session.')
  })

  it('a session folder that is a link to somewhere else is refused by picture, pictureFile, attachPicture and the save check', async () => {
    const h = setup()
    const s = await pictureSession(h)
    const located = await h.manager.pictureFile(s.id, PICTURE_ID)
    const folder = pictureDir(h.current(s.id).copilotSessionId!)
    const elsewhere = join(dir, 'elsewhere')
    mkdirSync(elsewhere)
    renameSync(folder, join(elsewhere, 'sess'))
    symlinkSync(join(elsewhere, 'sess'), folder) // the PNG is still valid, but now lies outside the account's picture folder
    for (const call of [() => h.manager.picture(s.id, PICTURE_ID), () => h.manager.pictureFile(s.id, PICTURE_ID), () => h.manager.attachPicture(s.id, PICTURE_ID)]) await expect(call()).rejects.toThrow('This picture is no longer available.')
    const save = savePictureCopy(located.path, 'png', { env: {}, codexHome: located.home, picture: { root: located.root! }, prefix: 'copilot', showSaveDialog: async () => ({ canceled: false, filePath: join(dir, 'saved.png') }) })
    await expect(save).rejects.toThrow(NO_PICTURE)
    expect(existsSync(join(dir, 'saved.png'))).toBe(false)
  })

  it('finding the extension logs no refusal for the extensions that do not exist', async () => {
    const h = setup()
    const s = await pictureSession(h)
    logged.length = 0
    await h.manager.picture(s.id, PICTURE_ID)
    await expect(h.manager.picture(s.id, 'e'.repeat(64))).rejects.toThrow('This picture is no longer available.')
    expect(logged.filter((l) => l.message === 'picture refused')).toEqual([])
  })

  it('a chat shows the picture too', async () => {
    const h = setup()
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'make-picture please' } as never)
    await until(() => h.current(chat.id).status === 'idle' && h.current(chat.id).turns === 1, 'the chat turn')
    expect(pictureEvents(await h.manager.loadEvents(chat.id))).toHaveLength(1)
  })

  it('the Copilot home keeps its file list and mtimes through a make-picture turn', async () => {
    const h = setup()
    writeFileSync(join(h.configDir, 'config.json'), '{}')
    mkdirSync(join(h.configDir, 'session-state'), { recursive: true })
    const snapshot = tree(h.configDir)
    await pictureSession(h)
    expect(tree(h.configDir)).toEqual(snapshot)
  })

  it('a reopened session shows the picture again from its history, and rebuilds the file when it is gone', async () => {
    const first = setup({ fake: true })
    const s = await first.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hello' })
    await until(() => first.current(s.id).turns === 1, 'the first turn')
    const copilotSessionId = first.repository.get(s.id)!.copilotSessionId!
    first.fake.history.set(copilotSessionId, [
      { type: 'user.message', data: { content: 'make-picture', messageId: 'u1' }, timestamp: t(1) },
      imageStart('A small red square'),
      asset(),
      complete({ content: 'Generated 1 image.', contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png' }] }),
      { type: 'assistant.message', data: { messageId: 'm1', content: 'Done.' }, timestamp: t(5) }
    ])
    const second = createHarness(profiles, [first.account, claude], { openCopilot: first.fake.open, repository: first.repository })
    const events = await second.manager.loadEvents(s.id)
    expect(pictureEvents(events)).toEqual([expect.objectContaining({ pictureId: PICTURE_ID, prompt: 'A small red square', width: 16 })])
    expect(await second.manager.picture(s.id, PICTURE_ID)).toMatchObject({ width: 16, height: 16 })
    rmSync(join(pictureDir(copilotSessionId), `${PICTURE_ID}.png`))
    await expect(second.manager.picture(s.id, PICTURE_ID)).rejects.toThrow('This picture is no longer available.')
    const third = createHarness(profiles, [first.account, claude], { openCopilot: first.fake.open, repository: first.repository })
    await third.manager.loadEvents(s.id)
    expect(existsSync(join(pictureDir(copilotSessionId), `${PICTURE_ID}.png`))).toBe(true)
    expect(await third.manager.picture(s.id, PICTURE_ID)).toMatchObject({ width: 16 })
  })
})

describe('the session config (B4.1) and the dev fake (B7)', () => {
  function runnerRig(summary: Partial<SessionSummary>) {
    const fake = createFakeCopilotSessions()
    const state = { summary: { id: 's1', profileId: 'p1', accountId: 'k1', projectPath: join(dir, 'project'), title: 't', titleSource: 'first_message', origin: 'dozer', status: 'working', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '', endedAt: null, turns: 0, effort: null, copilotMode: 'ask', ...summary } as SessionSummary, events: [] as ChatEvent[], done: 0 }
    const host: CopilotHost = {
      summary: () => state.summary,
      append: (e: ChatEvent) => void state.events.push(e),
      turnResult: (e: ChatEvent) => {
        state.events.push(e)
        state.done += 1
      },
      apply: () => undefined,
      notice: () => undefined,
      update: (changes: Partial<SessionSummary>) => void Object.assign(state.summary, changes),
      requestPermission: async () => ({ kind: 'allow_once' }),
      authFailed: () => undefined,
      setTitle: () => undefined
    } as unknown as CopilotHost
    const runner = createCopilotRunner({ host, account: { id: 'k1', label: 'Test-Copilot', configDir: '/tmp/x', provider: 'copilot' } as Account, open: fake.open, folder: join(dir, 'project'), run: () => 'ask', picturesRoot: join(home, 'pictures', 'k1') })
    return { fake, state, runner }
  }

  it('the config of a create and of a resume has imageGeneration enabled with saveToDisk false (decision 963), and keeps the config discovery off', async () => {
    const a = runnerRig({})
    await a.runner.send('hello', [])
    await until(() => a.state.done === 1, 'the first turn')
    expect(a.fake.sessions[0]!.config).toMatchObject({ imageGeneration: { enabled: true, saveToDisk: false }, enableConfigDiscovery: false, streaming: true })
    const b = runnerRig({ copilotSessionId: 'earlier-session' })
    await b.runner.send('hello again', [])
    await until(() => b.state.done === 1, 'the resumed turn')
    expect(b.fake.clientCalls).toContain('resumeSession')
    expect(b.fake.sessions[0]!.config).toMatchObject({ imageGeneration: { enabled: true, saveToDisk: false } })
  })

  it('a session created without imageGeneration answers make-picture with the failed tool result and no picture', async () => {
    const account = { id: 'k9', label: 'Test-Copilot-9', configDir: join(dir, 'k9'), provider: 'copilot' } as Account
    const client = createDevFakeCopilot({ env: { DOZER_HOME: home } }).open(account) as unknown as { createSession(config: Record<string, unknown>): Promise<{ send(m: unknown): Promise<string>; on(h: (e: CopilotEvent) => void): () => void }> }
    const session = await client.createSession({ workingDirectory: dir })
    const seen: CopilotEvent[] = []
    session.on((e) => seen.push(e))
    await session.send('make-picture please')
    await until(() => seen.some((e) => e.type === 'session.idle'), 'idle')
    expect(seen.some((e) => e.type === 'session.binary_asset')).toBe(false)
    expect(seen.find((e) => e.type === 'tool.execution_complete')?.data).toMatchObject({ toolCallId: 'fake-picture', success: false, error: { message: 'Image generation is not enabled for this session.' } })
  })

  it('with imageGeneration enabled the fake sends the start, the asset and the complete with the PNG; echo-attachment sends sha256:echo right after the user message', async () => {
    const account = { id: 'k8', label: 'Test-Copilot-8', configDir: join(dir, 'k8'), provider: 'copilot' } as Account
    const client = createDevFakeCopilot({ env: { DOZER_HOME: home } }).open(account) as unknown as { createSession(config: Record<string, unknown>): Promise<{ send(m: unknown): Promise<string>; on(h: (e: CopilotEvent) => void): () => void }> }
    const session = await client.createSession({ workingDirectory: dir, imageGeneration: { enabled: true } })
    const seen: CopilotEvent[] = []
    session.on((e) => seen.push(e))
    await session.send('make-picture echo-attachment')
    await until(() => seen.some((e) => e.type === 'session.idle'), 'idle')
    const types = seen.map((e) => e.type)
    expect(types.slice(0, 5)).toEqual(['user.message', 'session.binary_asset', 'tool.execution_start', 'session.binary_asset', 'tool.execution_complete'])
    expect(seen[1]!.data).toMatchObject({ assetId: 'sha256:echo', type: 'image' })
    expect(seen[3]!.data).toMatchObject({ assetId: `sha256:${PICTURE_ID}`, data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png', type: 'image', byteLength: PNG.length })
    expect(seen[2]!.data).toMatchObject({ toolCallId: 'fake-picture', toolName: 'image_generation', arguments: { prompt: 'A small red square' } })
  })

  it('FAKE_PICTURE_PNG_BASE64 is a 16 x 16 PNG', () => {
    expect(PNG.subarray(1, 4).toString()).toBe('PNG')
    expect(PNG.readUInt32BE(16)).toBe(16)
    expect(PNG.readUInt32BE(20)).toBe(16)
  })
})

// ---- the archive replay and the export (B6) ----
describe('the archive replay and the export of a Copilot picture (B6)', () => {
  const ID = '11111111-2222-4333-8444-555555555555'
  const line = (n: number, type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}): string => JSON.stringify({ id: `e${n}`, parentId: null, timestamp: t(n), type, data, ...extra })
  const account = (): Account => ({ id: 'k1', label: 'Test-Copilot', configDir: join(dir, 'gone'), lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt: t(0), deletedAt: null, provider: 'copilot' })
  const row = (): SessionSummary => baseSummary({ id: `copilot-${ID}`, profileId: '', accountId: 'k1', origin: 'external', copilotSessionId: ID, model: 'm1' })
  function snapshot(root: string): Record<string, string> {
    return existsSync(root) ? tree(root) : {}
  }

  it('an archive-copy events.jsonl with a make-picture turn gives a copilot_picture and writes the file into the picture folder only', async () => {
    const archive = join(dir, 'archive')
    const copy = join(archive, 'k1', 'copilot', 'session-state', ID)
    mkdirSync(copy, { recursive: true })
    writeFileSync(
      join(copy, 'events.jsonl'),
      [
        line(1, 'user.message', { content: 'make-picture', messageId: 'u1' }),
        line(2, 'tool.execution_start', { toolCallId: 'fake-picture', toolName: 'image_generation', arguments: { prompt: 'A small red square' } }),
        line(3, 'session.binary_asset', { assetId: 'sha256:x', byteLength: PNG.length, data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png', type: 'image' }),
        line(4, 'tool.execution_complete', { toolCallId: 'fake-picture', success: true, result: { content: 'Generated 1 image.' } }),
        line(5, 'assistant.message', { messageId: 'm1', content: 'Done.' })
      ].join('\n') + '\n'
    )
    const archiveBefore = snapshot(archive)
    const events = await copilotReplay({ summary: row(), account: account(), archiveRoot: archive })
    expect(pictureEvents(events)).toEqual([expect.objectContaining({ pictureId: PICTURE_ID, prompt: 'A small red square', width: 16, at: t(3) })])
    expect(JSON.stringify(events)).not.toContain(FAKE_PICTURE_PNG_BASE64)
    expect(readFileSync(join(pictureDir(ID), `${PICTURE_ID}.png`)).equals(PNG)).toBe(true)
    expect(snapshot(archive)).toEqual(archiveBefore)
    expect(existsSync(join(dir, 'gone'))).toBe(false)
  })

  it('an existing account Copilot home keeps its file list and mtimes through a replay of its own events.jsonl that rebuilds a missing picture', async () => {
    const configDir = join(dir, 'k1home')
    const folder = join(configDir, 'session-state', ID)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(configDir, 'config.json'), '{}')
    writeFileSync(join(folder, 'inuse.1.lock'), 'x')
    writeFileSync(
      join(folder, 'events.jsonl'),
      [
        line(1, 'user.message', { content: 'make-picture', messageId: 'u1' }),
        line(2, 'tool.execution_start', { toolCallId: 'fake-picture', toolName: 'image_generation', arguments: { prompt: 'A small red square' } }),
        line(3, 'session.binary_asset', { assetId: 'sha256:x', byteLength: PNG.length, data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png', type: 'image' })
      ].join('\n') + '\n'
    )
    const archive = join(dir, 'archive-empty')
    mkdirSync(archive)
    const before = tree(configDir)
    const own = await copilotReplay({ summary: row(), account: { ...account(), configDir }, archiveRoot: archive })
    expect(pictureEvents(own)).toHaveLength(1)
    expect(existsSync(join(pictureDir(ID), `${PICTURE_ID}.png`))).toBe(true)
    expect(tree(configDir)).toEqual(before)
    expect(readdirSync(archive)).toEqual([])
  })

  it('toMarkdown writes Picture: <prompt> under the agent heading, Picture without one, and neither bytes nor a path', () => {
    const meta = { sessionId: 's', profile: 'p', project: '/p', startedAt: t(0), endedAt: t(9), turns: 1 }
    const events: ChatEvent[] = [
      { type: 'user_message', id: 'u1', text: 'draw', attachments: [], at: t(1) },
      { type: 'copilot_picture', pictureId: PICTURE_ID, bytes: 79, width: 16, height: 16, prompt: 'a  red\nsquare', at: t(2) },
      { type: 'copilot_picture', pictureId: 'b'.repeat(64), bytes: 79, width: null, height: null, prompt: null, at: t(3) }
    ]
    const md = toMarkdown(events, meta, 'Copilot')
    expect(md).toContain('## Copilot\n\nPicture: a red square\n\nPicture\n')
    expect(md).not.toContain('base64')
    expect(md).not.toContain('/pictures/')
    expect(md).not.toContain(PICTURE_ID)
  })
})
