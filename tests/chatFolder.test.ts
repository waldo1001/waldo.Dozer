import { mkdtempSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { paths } from '../src/main/platform/paths'
import { chatFolder } from '../src/main/sessions/chat'
import { isChatPath } from '../src/shared/chat'

/** Slice 45a, B1 and B2 (decision 337, P17): one folder for all chats, and the one rule that says what a chat is. */

describe('chatFolder (B1)', () => {
  it('creates <CLAUNES_HOME>/chat-cwd with mode 0700 and returns its real path', () => {
    const real = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chatfolder-')))
    const link = join(mkdtempSync(join(tmpdir(), 'claunes-chatfolder-link-')), 'home')
    symlinkSync(real, link) // the CLI writes the REAL path into transcripts, so the folder must be its realpath, not the symlink
    const env = { CLAUNES_HOME: link }
    const folder = chatFolder(env)
    expect(paths.chatCwd(env)).toBe(join(link, 'chat-cwd'))
    expect(folder).toBe(join(real, 'chat-cwd'))
    expect(statSync(folder).isDirectory()).toBe(true)
    if (process.platform !== 'win32') expect(statSync(folder).mode & 0o777).toBe(0o700) // Unix file modes do not exist on Windows
  })

  it('answers the same folder again, and a different one for another home', () => {
    const a = { CLAUNES_HOME: realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chatfolder-a-'))) }
    const b = { CLAUNES_HOME: realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chatfolder-b-'))) }
    expect(chatFolder(a)).toBe(chatFolder(a))
    expect(chatFolder(a)).not.toBe(chatFolder(b))
  })

  it('makes the folder again when it was removed after the first answer', () => {
    const env = { CLAUNES_HOME: realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chatfolder-gone-'))) }
    const folder = chatFolder(env)
    rmSync(folder, { recursive: true })
    expect(chatFolder(env)).toBe(folder)
    expect(statSync(folder).isDirectory()).toBe(true)
  })
})

describe('isChatPath (B2)', () => {
  it('is true for the folder itself, with or without trailing slashes on either side', () => {
    expect(isChatPath('/a/chat-cwd/', '/a/chat-cwd')).toBe(true)
    expect(isChatPath('/a/chat-cwd', '/a/chat-cwd/')).toBe(true)
    expect(isChatPath('/a/chat-cwd', '/a/chat-cwd')).toBe(true)
  })

  it('is false for a folder inside it, a sibling, and when the folder is empty', () => {
    expect(isChatPath('/a/chat-cwd/x', '/a/chat-cwd')).toBe(false)
    expect(isChatPath('/a/chat-cwd2', '/a/chat-cwd')).toBe(false)
    expect(isChatPath('/a', '/a/chat-cwd')).toBe(false)
    expect(isChatPath('', '')).toBe(false)
    expect(isChatPath('/a/chat-cwd', '')).toBe(false)
  })
})
