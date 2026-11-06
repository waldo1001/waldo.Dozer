import * as nodeFs from 'node:fs'
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFilesService, type FilesService } from '../src/main/files/service'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'

/**
 * Slice 17b, review round 2 (F1, F2): the refusal of decision 136 holds against every other spelling of the same file. Everything
 * lives in a temp dir with a FAKE home and a FAKE CLAUNES_HOME: no real ~/.ssh, ~/.claude or account folder is ever read.
 * A test that needs a case-insensitive or normalization-insensitive volume, /.vol or a firmlink skips itself where the volume lacks it.
 */

const NOT_PART = 'not part of this session'
let root: string
let home: string
let claunesHome: string
let project: string
let accountDir: string
let calls: string[]

const NFC_HOME = 'héme'
const NFD_HOME = 'héme'

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-refusal-')))
  home = join(root, 'home')
  claunesHome = join(root, 'claunes')
  project = join(root, 'proj')
  accountDir = join(project, 'acct', 'claude')
  for (const dir of [join(home, '.ssh'), join(home, '.claude'), join(claunesHome, 'accounts', 'a1', 'claude'), join(claunesHome, 'run', 's1'), accountDir, join(root, NFC_HOME, '.ssh')]) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(join(home, '.ssh', 'id_rsa'), 'PRIVATE-KEY\n')
  writeFileSync(join(home, '.claude', '.credentials.json'), 'TOKEN\n')
  writeFileSync(join(claunesHome, 'accounts', 'a1', 'claude', 'settings.json'), 'ACCOUNT-SETTINGS\n')
  writeFileSync(join(claunesHome, 'run', 's1', 'settings.json'), 'RUN-SECRET\n')
  writeFileSync(join(accountDir, 'settings.json'), 'PROJECT-ACCOUNT-SETTINGS\n')
  writeFileSync(join(project, '.credentials.json'), 'PROJECT-TOKEN\n')
  writeFileSync(join(root, NFC_HOME, '.ssh', 'id_rsa'), 'UNICODE-KEY\n')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const assistant = (...paths: string[]): ChatEvent => ({
  type: 'assistant_message',
  messageId: 'm',
  blocks: [{ type: 'text', text: paths.map((p) => `see \`${p}\``).join(' and ') }],
  model: 'm',
  at: '2026-11-06T00:00:00.000Z'
})

function service(mentions: string[] = [], homeDir = home): FilesService {
  calls = []
  const summary = { id: 's1', projectPath: project } as SessionSummary
  return createFilesService({
    manager: { list: () => [summary], loadEvents: async () => (mentions.length ? [assistant(...mentions)] : []) },
    accounts: () => [{ configDir: accountDir }, { configDir: join(claunesHome, 'accounts', 'a1', 'claude') }],
    home: homeDir,
    claunesHome,
    shell: { openPath: async (p) => (calls.push(`open:${p}`), ''), showItemInFolder: (p) => void calls.push(`reveal:${p}`) },
    fs: nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
}

/**
 * A volume without the feature under test skips the test. On macOS CI every feature here exists, so a missing one means the detection
 * is wrong or the runner changed: that must fail, not hide behind a skip.
 */
function missing(ctx: { skip: () => never }, what: string): never {
  if (process.env['CI'] && process.platform === 'darwin') throw new Error(`CI on macOS must have: ${what}`)
  return ctx.skip()
}

/** Skips the test when `variant` does not reach the same file as `original` (a case-sensitive or normalization-sensitive volume, no /.vol, no firmlink). */
function sameFile(original: string, variant: string): boolean {
  try {
    const a = statSync(original, { bigint: true })
    const b = statSync(variant, { bigint: true })
    return a.dev === b.dev && a.ino === b.ino
  } catch {
    return false
  }
}

async function refuses(svc: FilesService, path: string): Promise<void> {
  await expect(svc.read('s1', path)).rejects.toThrow(NOT_PART)
  await expect(svc.open('s1', path)).rejects.toThrow(NOT_PART)
  await expect(svc.reveal('s1', path)).rejects.toThrow(NOT_PART)
  await expect(svc.watch('s1', path)).rejects.toThrow(NOT_PART)
  expect(calls).toEqual([])
}

describe('F1: case variants of a refused location', () => {
  it('a project file literally named .CREDENTIALS.JSON is refused (any volume)', async () => {
    mkdirSync(join(project, 'lit'), { recursive: true })
    writeFileSync(join(project, 'lit', '.CREDENTIALS.JSON'), 'UPPER-TOKEN\n')
    await refuses(service(), join(project, 'lit', '.CREDENTIALS.JSON'))
  })
  it('<project>/.CREDENTIALS.JSON reaching .credentials.json is refused', async (ctx) => {
    if (!sameFile(join(project, '.credentials.json'), join(project, '.CREDENTIALS.JSON'))) return missing(ctx, 'the same file under another spelling')
    await refuses(service(), join(project, '.CREDENTIALS.JSON'))
  })
  it('<project>/acct/CLAUDE/settings.json (the account dir spelled in upper case) is refused', async (ctx) => {
    if (!sameFile(accountDir, join(project, 'acct', 'CLAUDE'))) return missing(ctx, 'the same file under another spelling')
    await refuses(service(), join(project, 'acct', 'CLAUDE', 'settings.json'))
  })
  it('a mentioned <home>/.SSH/id_rsa is refused', async (ctx) => {
    if (!sameFile(join(home, '.ssh'), join(home, '.SSH'))) return missing(ctx, 'the same file under another spelling')
    const path = join(home, '.SSH', 'id_rsa')
    await refuses(service([path]), path)
  })
  it('a mentioned <home>/.claude/.CREDENTIALS.JSON is refused', async (ctx) => {
    if (!sameFile(join(home, '.claude', '.credentials.json'), join(home, '.claude', '.CREDENTIALS.JSON'))) return missing(ctx, 'the same file under another spelling')
    const path = join(home, '.claude', '.CREDENTIALS.JSON')
    await refuses(service([path]), path)
  })
  it('a mentioned <claunesHome>/ACCOUNTS/a1/claude/settings.json is refused', async (ctx) => {
    if (!sameFile(join(claunesHome, 'accounts'), join(claunesHome, 'ACCOUNTS'))) return missing(ctx, 'the same file under another spelling')
    const path = join(claunesHome, 'ACCOUNTS', 'a1', 'claude', 'settings.json')
    await refuses(service([path]), path)
  })
  it('a mentioned file literally in an upper-case spelling of a refused root name is refused (any volume)', async () => {
    mkdirSync(join(home, '.SSH-copy'), { recursive: true })
    const literal = join(home, '.SSH')
    mkdirSync(literal, { recursive: true })
    writeFileSync(join(literal, 'extra'), 'x\n')
    await refuses(service([join(literal, 'extra')]), join(literal, 'extra'))
  })
})

describe('F1: other spellings of the same file', () => {
  it('a mentioned /System/Volumes/Data<home>/.ssh/id_rsa (firmlink) is refused', async (ctx) => {
    const path = join('/System/Volumes/Data', home, '.ssh', 'id_rsa')
    if (!sameFile(join(home, '.ssh', 'id_rsa'), path)) return missing(ctx, 'the same file under another spelling')
    await refuses(service([path]), path)
  })
  it('a mentioned /.vol/<dev>/<ino> of an account file is refused', async (ctx) => {
    const file = join(claunesHome, 'accounts', 'a1', 'claude', 'settings.json')
    const st = statSync(file, { bigint: true })
    const path = `/.vol/${st.dev}/${st.ino}`
    if (!sameFile(file, path)) return missing(ctx, 'the same file under another spelling')
    await refuses(service([path]), path)
  })
  it('an NFD spelling of a refused path under a Unicode home is refused', async (ctx) => {
    const nfc = join(root, NFC_HOME)
    const path = join(root, NFD_HOME, '.ssh', 'id_rsa')
    if (!sameFile(join(nfc, '.ssh', 'id_rsa'), path)) return missing(ctx, 'the same file under another spelling')
    await refuses(service([path], nfc), path)
  })
  it('an NFC spelling is refused when the home is spelled NFD', async (ctx) => {
    const path = join(root, NFC_HOME, '.ssh', 'id_rsa')
    if (!sameFile(path, join(root, NFD_HOME, '.ssh', 'id_rsa'))) return missing(ctx, 'the same file under another spelling')
    await refuses(service([path], join(root, NFD_HOME)), path)
  })
  it('.credentialſ.json (long s, folded to .credentials.json on a case-insensitive volume) is refused', async (ctx) => {
    const variant = join(project, '.credentialſ.json')
    if (!sameFile(join(project, '.credentials.json'), variant)) return missing(ctx, 'the same file under another spelling')
    await refuses(service(), variant)
  })
})

describe('F1: identity, not spelling (a hard link sees only a root that is itself a file)', () => {
  it('a hard link in the project to ~/.claude/.credentials.json is refused: read, open, reveal, watch and the tree', async () => {
    const link = join(project, 'notes.txt')
    linkSync(join(home, '.claude', '.credentials.json'), link)
    await refuses(service(), link)
    const listing = await service().list('s1', project)
    expect(listing.entries.find((e) => e.name === 'notes.txt')?.locked).toBe(true)
  })
  it("a hard link in the project to an account's <configDir>/.credentials.json is refused: read, open, reveal, watch and the tree", async () => {
    const token = join(claunesHome, 'accounts', 'a1', 'claude', '.credentials.json')
    writeFileSync(token, 'ACCOUNT-TOKEN\n')
    const link = join(project, 'acct-token.txt')
    linkSync(token, link)
    await refuses(service(), link)
    const listing = await service().list('s1', project)
    expect(listing.entries.find((e) => e.name === 'acct-token.txt')?.locked).toBe(true)
  })
})

describe('F2: <CLAUNES_HOME>/run is refused', () => {
  it('a mentioned run file (settings and MCP configs with secrets) is refused, with and without a mention', async () => {
    const path = join(claunesHome, 'run', 's1', 'settings.json')
    await refuses(service([path]), path)
    await refuses(service(), path)
  })
})

describe('F1: the tree', () => {
  it('locks an entry named in a case variant of .credentials.json', async () => {
    const dir = join(project, 'tree')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '.Credentials.JSON'), 'x\n')
    writeFileSync(join(dir, 'plain.txt'), 'x\n')
    const listing = await service().list('s1', dir)
    expect(listing.entries.map((e) => [e.name, e.locked])).toEqual([
      ['.Credentials.JSON', true],
      ['plain.txt', false]
    ])
  })
  it('locks the account dir whatever its spelling in the project', async () => {
    const listing = await service().list('s1', join(project, 'acct'))
    expect(listing.entries.map((e) => [e.name, e.locked])).toEqual([['claude', true]])
  })
})
