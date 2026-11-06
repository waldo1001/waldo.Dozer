import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { paths } from '../src/main/platform/paths'
import { CHAT_SYSTEM_PROMPT, CHAT_TITLE, CHAT_TOOLS, chatFolder } from '../src/main/sessions/chat'
import { parseNewChatRequest } from '../src/main/sessions/validate'
import { TitleService } from '../src/main/overview/titles'
import { fallbackModelList } from '../src/shared/models'
import { argvExposure } from '../src/main/setups/argv'
import { assistantText, createFakeSdk, resultError, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile, settingsOf } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

/** Slice 45a, B2-B8 (decisions 317-344): a chat is a session on an account with no profile, in the chat folder. */

const folder = (): string => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chatmgr-')))
  const dir = join(home, 'chat-cwd')
  mkdirSync(dir)
  return dir
}

function chatHarness(extra: Parameters<typeof createHarness>[2] = {}, accounts = [makeAccount()]) {
  const chat = folder()
  const getProfile = vi.fn((id: string) => {
    if (id !== 'p1') throw new Error(`Unknown profile ${id}`)
    return makeProfile()
  })
  const h = createHarness([makeProfile()], accounts, { chatFolder: () => chat, getProfile, ...extra })
  return { ...h, chat, getProfile }
}

describe('startChat (B3)', () => {
  it('makes an empty chat on the account: no profile, the chat folder, "New chat", not started, no process', async () => {
    const h = chatHarness()
    const s = await h.manager.startChat({ accountId: 'a1' })
    expect(s).toMatchObject({ profileId: '', accountId: 'a1', projectPath: h.chat, title: CHAT_TITLE, titleSource: 'first_message', origin: 'claunes', status: 'idle', model: null, permissionMode: 'default', started: false, turns: 0 })
    expect(h.runs).toHaveLength(0)
    expect(h.repository.get(s.id)).toMatchObject({ profileId: '', projectPath: h.chat })
    expect(h.getProfile).not.toHaveBeenCalled()
  })

  it('with a first message it starts a process at once and titles the chat by the message', async () => {
    const h = chatHarness()
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'What is the capital of Peru?' })
    expect(h.runs).toHaveLength(1)
    expect(s.title).toBe('What is the capital of Peru?')
    expect(h.runs[0]!.options.sessionId).toBe(s.id)
  })

  it('a resume needs a message', async () => {
    const h = chatHarness()
    await expect(h.manager.startChat({ accountId: 'a1', resumeSessionId: '11111111-1111-4111-8111-111111111111' })).rejects.toThrow('Resuming a session needs a message to send')
  })

  it('an unknown or deleted account is refused', async () => {
    const h = chatHarness({}, [makeAccount({ id: 'gone', deletedAt: '2026-11-01T00:00:00.000Z' })])
    await expect(h.manager.startChat({ accountId: 'nope' })).rejects.toThrow('The account of this chat no longer exists.')
    await expect(h.manager.startChat({ accountId: 'gone' })).rejects.toThrow('The account of this chat no longer exists.')
  })

  it('an account whose config dir is ~/.claude is refused (decision 65)', async () => {
    const h = chatHarness({}, [makeAccount({ id: 'src', configDir: paths.defaultClaudeDir() })])
    await expect(h.manager.startChat({ accountId: 'src' })).rejects.toThrow(/does not run sessions on ~\/\.claude/)
    expect(h.runs).toHaveLength(0)
  })

  it('a resume of a stored session outside the chat folder is refused', async () => {
    const h = chatHarness()
    h.repository.upsert(summary({ id: '22222222-2222-4222-8222-222222222222', projectPath: '/work/alpha', accountId: 'a1' }))
    await expect(h.manager.startChat({ accountId: 'a1', firstMessage: 'hi', resumeSessionId: '22222222-2222-4222-8222-222222222222' })).rejects.toThrow('That session is not a chat.')
    expect(h.runs).toHaveLength(0)
  })

  it('a resume of an archived chat (not stored) runs under the given account with resume', async () => {
    const h = chatHarness()
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'again', resumeSessionId: '33333333-3333-4333-8333-333333333333' })
    expect(s.id).toBe('33333333-3333-4333-8333-333333333333')
    expect(h.runs[0]!.options.resume).toBe(s.id)
    expect(h.runs[0]!.options.sessionId).toBeUndefined()
  })

  it('a regular start in the chat folder is refused', async () => {
    const h = chatHarness()
    await expect(h.manager.start({ profileId: 'p1', projectPath: h.chat, firstMessage: 'x' })).rejects.toThrow('This folder belongs to chats. Start a chat instead.')
    expect(h.runs).toHaveLength(0)
  })
})

describe('the chat boundary fails closed', () => {
  const UNAVAILABLE = 'Chats are unavailable: the chat folder could not be made.'
  /** A home whose chat-cwd is a regular file, so the folder cannot be made. */
  const brokenFolder = (): (() => string) => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chatmgr-broken-')))
    writeFileSync(join(home, 'chat-cwd'), 'not a folder')
    return () => chatFolder({ CLAUNES_HOME: home })
  }

  it('startChat rejects and saves nothing when the chat folder cannot be made', async () => {
    const h = chatHarness({ chatFolder: brokenFolder() })
    await expect(h.manager.startChat({ accountId: 'a1' })).rejects.toThrow(UNAVAILABLE)
    await expect(h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })).rejects.toThrow(UNAVAILABLE)
    await expect(h.manager.startChat({ accountId: 'a1', firstMessage: 'hi', resumeSessionId: '44444444-4444-4444-8444-444444444444' })).rejects.toThrow(UNAVAILABLE)
    expect(h.repository.list()).toEqual([])
    expect(h.runs).toHaveLength(0)
  })

  it('a stored chat can never reach the profile-gone bare setup: without its folder a send is refused and no process starts', async () => {
    const h = chatHarness({ chatFolder: brokenFolder() })
    h.repository.upsert(summary({ id: '55555555-5555-4555-8555-555555555555', profileId: '', accountId: 'a1', projectPath: '/somewhere/chat-cwd', status: 'idle' }))
    await expect(h.manager.send('55555555-5555-4555-8555-555555555555', 'hello')).rejects.toThrow(UNAVAILABLE)
    expect(h.runs).toHaveLength(0)
  })

  it('a session with no profile that is not in the chat folder is refused too', async () => {
    const h = chatHarness()
    h.repository.upsert(summary({ id: '66666666-6666-4666-8666-666666666666', profileId: '', accountId: 'a1', projectPath: '/work/alpha', status: 'idle' }))
    await expect(h.manager.send('66666666-6666-4666-8666-666666666666', 'hello')).rejects.toThrow(UNAVAILABLE)
    expect(h.runs).toHaveLength(0)
  })

  it('a symlink to the chat folder is the chat folder: a regular start is refused', async () => {
    const h = chatHarness()
    const link = join(mkdtempSync(join(tmpdir(), 'claunes-chatmgr-link-')), 'looks-innocent')
    symlinkSync(h.chat, link)
    await expect(h.manager.start({ profileId: 'p1', projectPath: link, firstMessage: 'x' })).rejects.toThrow('This folder belongs to chats. Start a chat instead.')
    expect(h.runs).toHaveLength(0)
    expect(h.repository.list()).toEqual([])
  })
})

describe('the options of a chat run (B4, B6)', () => {
  it('the first send launches with the folder, the chat tools, the system prompt, default mode and no setting sources', async () => {
    const h = chatHarness()
    const s = await h.manager.startChat({ accountId: 'a1' })
    await h.manager.send(s.id, 'hello')
    await flush()
    expect(h.runs).toHaveLength(1)
    const o = h.runs[0]!.options
    expect(o.cwd).toBe(h.chat)
    expect(o.tools).toEqual([...CHAT_TOOLS])
    expect(o.allowedTools).toEqual([...CHAT_TOOLS])
    expect(o.systemPrompt).toBe(CHAT_SYSTEM_PROMPT)
    expect(o.permissionMode).toBe('default')
    expect(o.settingSources).toEqual([])
    expect(o.model).toBeUndefined()
    expect(o.sessionId).toBe(s.id)
    expect(o.resume).toBeUndefined()
    expect(o.canUseTool).toBeTypeOf('function')
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(settingsOf(o)).toMatchObject({ disableAllHooks: true })
    expect(h.getProfile).not.toHaveBeenCalled()
    expect(h.prepared).toEqual([]) // no setup folder is built for a chat
  })

  it('the chat options put nothing secret on the command line (decision 80)', async () => {
    const h = chatHarness({ readAccountMcpServers: () => ({ srv: { type: 'stdio', command: 'x', env: { TOKEN: 'SECRET-TOKEN-0123456789' } } }) })
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const args = argvExposure(h.runs[0]!.options).join('\u0000')
    expect(args).not.toContain('SECRET-TOKEN-0123456789')
    expect(args).toContain('--tools=WebSearch,WebFetch,ToolSearch')
    expect(s.profileId).toBe('')
  })

  it('a regular start then send passes no system prompt, no tools and no allowed tools', async () => {
    const h = chatHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    await h.manager.send(s.id, 'hello')
    await flush()
    const o = h.runs[0]!.options
    expect(o).not.toHaveProperty('systemPrompt')
    expect(o).not.toHaveProperty('tools')
    expect(o).not.toHaveProperty('allowedTools')
    expect(o.settingSources).toEqual(['project', 'local'])
  })

  it('after a restart (a new manager on the same repository) a send resumes the chat id with the chat options', async () => {
    const first = chatHarness()
    const s = await first.manager.startChat({ accountId: 'a1', firstMessage: 'one' })
    first.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    const second = chatHarness({ repository: first.repository, chatFolder: () => first.chat })
    await second.manager.send(s.id, 'two')
    await flush()
    expect(second.runs).toHaveLength(1)
    const o = second.runs[0]!.options
    expect(o.resume).toBe(s.id)
    expect(o.sessionId).toBeUndefined()
    expect(o.tools).toEqual([...CHAT_TOOLS])
    expect(o.systemPrompt).toBe(CHAT_SYSTEM_PROMPT)
    expect(o.cwd).toBe(first.chat)
  })

  it('a first message that is only spaces keeps the title "New chat"', async () => {
    const h = chatHarness()
    const s = await h.manager.startChat({ accountId: 'a1' })
    await h.manager.send(s.id, '   ')
    await flush()
    expect(h.manager.list().find((x) => x.id === s.id)!.title).toBe(CHAT_TITLE)
  })
})

describe('what else knows about profiles (B8)', () => {
  it('commands answers an empty ready list and starts no process', async () => {
    const h = chatHarness()
    const s = await h.manager.startChat({ accountId: 'a1' })
    await expect(h.manager.commands(s.id, true)).resolves.toEqual({ state: 'ready', commands: [] })
    expect(h.runs).toHaveLength(0)
  })

  it('setPermissionMode is refused for a chat and still works for a session', async () => {
    const h = chatHarness()
    const s = await h.manager.startChat({ accountId: 'a1' })
    await expect(h.manager.setPermissionMode(s.id, 'plan')).rejects.toThrow('A chat always asks before connector actions.')
    expect(h.manager.list().find((x) => x.id === s.id)!.permissionMode).toBe('default')
    const regular = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    await h.manager.setPermissionMode(regular.id, 'plan')
    expect(h.manager.list().find((x) => x.id === regular.id)!.permissionMode).toBe('plan')
  })

  it('an authentication failure reports the ACCOUNT id and the notice says "this account"', async () => {
    const onAuthFailure = vi.fn()
    const h = chatHarness({ onAuthFailure })
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const AUTH = 'Failed to authenticate: OAuth session expired and could not be refreshed'
    h.runs[0]!.emit(assistantText(s.id, AUTH))
    h.runs[0]!.emit(resultError(s.id, [AUTH]))
    await flush()
    expect(onAuthFailure).toHaveBeenCalledOnce()
    expect(onAuthFailure).toHaveBeenCalledWith('a1', s.id)
    const notice = h.events(s.id).find((e) => e.type === 'notice' && e.level === 'error')
    expect(notice && notice.type === 'notice' && notice.text).toBe('The login of this account has expired. Log in again from Needs me, then send your message again.')
  })

  it('a session still says "this profile"', async () => {
    const h = chatHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    h.runs[0]!.emit(resultError(s.id, ['Failed to authenticate: OAuth session expired and could not be refreshed']))
    await flush()
    expect(h.events(s.id).some((e) => e.type === 'notice' && /this profile/.test(e.text))).toBe(true)
  })

  it('chatModels answers the fallback list for an account whose models were never read', async () => {
    const h = chatHarness()
    await expect(h.manager.chatModels('a1')).resolves.toEqual(fallbackModelList())
  })

  it('a file that cannot go into a chat shows as "Not attached:" and the message still goes', async () => {
    const h = chatHarness()
    const dir = mkdtempSync(join(tmpdir(), 'claunes-chatmgr-file-'))
    const zip = join(dir, 'a.zip')
    writeFileSync(zip, 'PK\u0003\u0004 zip')
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'see file', attachments: [{ path: zip, name: 'a.zip', kind: 'other' }] })
    await flush()
    expect(h.events(s.id).some((e) => e.type === 'notice' && e.text === "Not attached: a.zip can't go into a chat: too large or not a supported type.")).toBe(true)
    expect(JSON.stringify(h.runs[0]!.sentPrompts)).not.toContain('Attached file:')
  })
})

describe('TitleService for a chat (B8)', () => {
  it('uses the account and a profile-less setup: getProfile is not called and the title is applied', async () => {
    const { client, runs } = createFakeSdk()
    const getProfile = vi.fn(() => {
      throw new Error('no profile')
    })
    const applied: Array<[string, string]> = []
    const service = new TitleService({ sdk: () => client, getProfile, getAccount: (id) => (id === 'a1' ? makeAccount() : undefined), claudePath: '/opt/claude', loginShellPath: async () => undefined, apply: (id, title) => applied.push([id, title]) })
    service.onTurnFinished({ summary: summary({ id: 'c1', profileId: '', accountId: 'a1', projectPath: '/x/chat-cwd', titleSource: 'first_message', turns: 1 }), firstMessage: 'Plan my trip', firstReply: 'Sure' })
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0]!.options.tools).toEqual([])
    expect(runs[0]!.options.model).toBe('claude-haiku-5-5')
    runs[0]!.emit(assistantText('t', 'Trip planning help'))
    runs[0]!.emit(resultSuccess('t'))
    await vi.waitFor(() => expect(applied).toEqual([['c1', 'Trip planning help']]))
    expect(getProfile).not.toHaveBeenCalled()
  })
})

describe('parseNewChatRequest', () => {
  it('needs an account id and takes no profile or folder', () => {
    expect(parseNewChatRequest({ accountId: 'a1' })).toEqual({ accountId: 'a1' })
    expect(() => parseNewChatRequest({})).toThrow('Invalid account id')
    expect(() => parseNewChatRequest(null)).toThrow('Invalid chat request')
    expect(parseNewChatRequest({ accountId: 'a1', profileId: 'p1', projectPath: '/x' })).toEqual({ accountId: 'a1' })
  })

  it('carries the first message, model and resume id, and checks them', () => {
    expect(parseNewChatRequest({ accountId: 'a1', firstMessage: 'hi', model: 'm', resumeSessionId: 's1' })).toEqual({ accountId: 'a1', firstMessage: 'hi', model: 'm', resumeSessionId: 's1' })
    expect(() => parseNewChatRequest({ accountId: 'a1', firstMessage: 5 })).toThrow('Invalid first message')
  })

  it('a picked path must be granted, as for a session', () => {
    const file = { name: 'a.txt', kind: 'text', path: '/tmp/a.txt' }
    expect(() => parseNewChatRequest({ accountId: 'a1', attachments: [file] })).toThrow('That file was not picked')
    expect(parseNewChatRequest({ accountId: 'a1', attachments: [file] }, () => true).attachments).toEqual([file])
  })
})
