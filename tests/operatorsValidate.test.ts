import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkExistingFolder, validateColor, validateIcon, validateInstructions, validateName, validateProfile } from '../src/main/operators/validate'
import type { Account, Operator, Profile } from '../src/shared/contracts'

// Slice 210a (B2): the rules and their literal texts.

const op = (over: Partial<Operator> = {}): Operator => ({
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: '/work/o1',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T09:00:00.000Z',
  removedAt: null,
  ...over
})

describe('validateName', () => {
  it('refuses an empty name and a name of spaces', () => {
    expect(validateName('', [])).toEqual({ ok: false, error: 'Give it a name.' })
    expect(validateName('  ', [])).toEqual({ ok: false, error: 'Give it a name.' })
  })
  it('refuses 41 characters, accepts 40, and trims', () => {
    expect(validateName('x'.repeat(41), [])).toEqual({ ok: false, error: 'Names can be 40 characters at most.' })
    expect(validateName('x'.repeat(40), [])).toEqual({ ok: true, value: 'x'.repeat(40) })
    expect(validateName('  Tank ', [])).toEqual({ ok: true, value: 'Tank' })
  })
  it('refuses a name equal ignoring case to a live operator, with the typed name in the text', () => {
    expect(validateName('tank', [op()])).toEqual({ ok: false, error: 'Another operator is already called tank.' })
  })
  it('accepts the name of a removed operator', () => {
    expect(validateName('tank', [op({ removedAt: '2026-12-24T00:00:00.000Z' })])).toEqual({ ok: true, value: 'tank' })
  })
  it('refuses Dozer in any case', () => {
    expect(validateName('dozer', [])).toEqual({ ok: false, error: 'Another operator is already called dozer.' })
  })
  it('lets an operator keep its own name', () => {
    expect(validateName('Tank', [op()], 'o1')).toEqual({ ok: true, value: 'Tank' })
  })
  it('refuses a value that is not a string as no name', () => {
    expect(validateName(7, [])).toEqual({ ok: false, error: 'Give it a name.' })
  })
})

describe('validateProfile', () => {
  const profiles: Record<string, Pick<Profile, 'deletedAt' | 'accountId'>> = {
    claude: { deletedAt: null, accountId: 'ac' },
    local: { deletedAt: null, accountId: 'al' },
    codex: { deletedAt: null, accountId: 'ax' },
    gone: { deletedAt: '2026-12-01T00:00:00.000Z', accountId: 'ac' }
  }
  const accounts: Record<string, Pick<Account, 'provider'>> = { ac: { provider: 'claude' }, al: { provider: 'local' }, ax: { provider: 'codex' } }
  const deps = { getProfile: (id: string) => profiles[id], getAccount: (id: string) => accounts[id] as Account | undefined }
  it('refuses an unknown and a deleted profile', () => {
    expect(validateProfile('nope', deps)).toEqual({ ok: false, error: 'Profile not found.' })
    expect(validateProfile('gone', deps)).toEqual({ ok: false, error: 'Profile not found.' })
    expect(validateProfile(5, deps)).toEqual({ ok: false, error: 'Profile not found.' })
  })
  it('accepts a profile of any provider (slice 214a)', () => {
    expect(validateProfile('claude', deps)).toEqual({ ok: true, value: 'claude' })
    expect(validateProfile('local', deps)).toEqual({ ok: true, value: 'local' })
    expect(validateProfile('codex', deps)).toEqual({ ok: true, value: 'codex' })
  })
})

describe('icon, colour and instructions', () => {
  it('icon: null, one grapheme or a letter pass; two letters, empty and a non-string fail', () => {
    expect(validateIcon(null)).toEqual({ ok: true, value: null })
    expect(validateIcon('T')).toEqual({ ok: true, value: 'T' })
    expect(validateIcon('👍🏽')).toEqual({ ok: true, value: '👍🏽' })
    for (const bad of ['ab', '', 3]) expect(validateIcon(bad)).toEqual({ ok: false, error: 'One emoji or one letter.' })
  })
  it('colour: null and #rrggbb pass; red fails', () => {
    expect(validateColor(null)).toEqual({ ok: true, value: null })
    expect(validateColor('#d97757')).toEqual({ ok: true, value: '#d97757' })
    expect(validateColor('red')).toEqual({ ok: false, error: 'Pick a colour.' })
    expect(validateColor('#abc')).toEqual({ ok: false, error: 'Pick a colour.' })
  })
  it('instructions: 20,000 pass as typed, 20,001 fail', () => {
    const text = ' ' + 'x'.repeat(19_998) + ' '
    expect(validateInstructions(text)).toEqual({ ok: true, value: text })
    expect(validateInstructions('x'.repeat(20_001))).toEqual({ ok: false, error: 'Instructions can be 20,000 characters at most.' })
  })
})

describe('checkExistingFolder', () => {
  let root: string
  let home: string
  let chat: string
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-operators-validate-')))
    home = join(root, 'dozer-home')
    chat = join(home, 'chat-cwd')
    mkdirSync(chat, { recursive: true })
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))
  const deps = (operators: Operator[] = []) => ({ chatFolder: chat, dozerHome: home, operators })

  it('says Folder not found for a missing path and for a file', () => {
    writeFileSync(join(root, 'file.txt'), 'x')
    expect(checkExistingFolder(join(root, 'nope'), deps())).toEqual({ ok: false, error: 'Folder not found.' })
    expect(checkExistingFolder(join(root, 'file.txt'), deps())).toEqual({ ok: false, error: 'Folder not found.' })
    expect(checkExistingFolder(3 as unknown as string, deps())).toEqual({ ok: false, error: 'Folder not found.' })
  })
  it('refuses a path that is not absolute, whatever the working folder is', () => {
    for (const relative of ['.', '..', 'fresh', './fresh']) {
      expect(checkExistingFolder(relative, deps())).toEqual({ ok: false, error: 'Folder not found.' })
    }
  })
  it('refuses the chat folder', () => {
    expect(checkExistingFolder(chat, deps())).toEqual({ ok: false, error: 'This folder belongs to chats.' })
  })
  it("refuses DOZER_HOME and a folder inside it, also through a link", () => {
    mkdirSync(join(home, 'inner'))
    const text = "This folder is part of Dozer's own data."
    expect(checkExistingFolder(home, deps())).toEqual({ ok: false, error: text })
    expect(checkExistingFolder(join(home, 'inner'), deps())).toEqual({ ok: false, error: text })
    if (process.platform !== 'win32') {
      // POSIX links: Windows needs a privilege to make a symlink.
      symlinkSync(join(home, 'inner'), join(root, 'to-inner'))
      expect(checkExistingFolder(join(root, 'to-inner'), deps())).toEqual({ ok: false, error: text })
    }
  })
  it("refuses another operator's home, and a link to it", () => {
    const other = join(root, 'other')
    mkdirSync(other)
    const operators = [op({ homePath: other, name: 'Tank' })]
    expect(checkExistingFolder(other, deps(operators))).toEqual({ ok: false, error: 'This folder already belongs to Tank.' })
    if (process.platform !== 'win32') {
      // POSIX links: Windows needs a privilege to make a symlink.
      symlinkSync(other, join(root, 'link'))
      expect(checkExistingFolder(join(root, 'link'), deps(operators))).toEqual({ ok: false, error: 'This folder already belongs to Tank.' })
    }
  })
  it('does not count a removed operator', () => {
    const other = join(root, 'other')
    mkdirSync(other)
    expect(checkExistingFolder(other, deps([op({ homePath: other, removedAt: '2026-12-24T00:00:00.000Z' })]))).toEqual({ ok: true, realPath: other })
  })
  it('accepts a fresh folder and returns its resolved path', () => {
    const fresh = join(root, 'fresh')
    mkdirSync(fresh)
    expect(checkExistingFolder(fresh, deps())).toEqual({ ok: true, realPath: fresh })
  })
  describe('a Claude worktree (slice 218, B2)', () => {
    const text = 'This folder is a Claude worktree. Pick its repo instead.'
    let repo: string
    let worktree: string
    beforeEach(() => {
      repo = join(root, 'repo')
      worktree = join(repo, '.claude', 'worktrees', 'w')
      mkdirSync(join(worktree, 'sub'), { recursive: true })
    })

    it('refuses the worktree folder', () => {
      expect(checkExistingFolder(worktree, deps([]))).toEqual({ ok: false, error: text })
    })
    it('refuses a folder inside a worktree', () => {
      expect(checkExistingFolder(join(worktree, 'sub'), deps())).toEqual({ ok: false, error: text })
    })
    it('accepts the worktrees folder itself and the repo', () => {
      const worktrees = join(repo, '.claude', 'worktrees')
      expect(checkExistingFolder(worktrees, deps())).toEqual({ ok: true, realPath: worktrees })
      expect(checkExistingFolder(repo, deps())).toEqual({ ok: true, realPath: repo })
    })
    // POSIX links: Windows needs a privilege to make a symlink.
    it.skipIf(process.platform === 'win32')('refuses a link to a worktree: the check runs on the real path', () => {
      symlinkSync(worktree, join(root, 'elsewhere'))
      expect(checkExistingFolder(join(root, 'elsewhere'), deps())).toEqual({ ok: false, error: text })
    })
    it('says worktree, not owned, for a worktree of a repo an operator has', () => {
      expect(checkExistingFolder(worktree, deps([op({ homePath: repo, name: 'Tank' })]))).toEqual({ ok: false, error: text })
    })
    it("still says Dozer's own data for a worktree under DOZER_HOME", () => {
      const inHome = join(home, '.claude', 'worktrees', 'w')
      mkdirSync(inHome, { recursive: true })
      expect(checkExistingFolder(inHome, deps())).toEqual({ ok: false, error: "This folder is part of Dozer's own data." })
    })
  })
})
