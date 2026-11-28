import { describe, expect, it } from 'vitest'
import { commandText, isRunnableLang, runPlatform } from '../src/shared/runnable'

describe('Run languages by platform (slice 116b, B9)', () => {
  it.each(['powershell', 'pwsh', 'ps1', 'PS', 'console'])('win32 runs %s', (lang) => {
    expect(isRunnableLang(lang, 'win32')).toBe(true)
  })
  it('win32 runs an unlabelled block', () => {
    expect(isRunnableLang(null, 'win32')).toBe(true)
  })
  it.each(['bash', 'sh', 'zsh', 'shell'])('win32 does not run %s', (lang) => {
    expect(isRunnableLang(lang, 'win32')).toBe(false)
  })
  it('keeps the Mac list by default and for other', () => {
    expect(isRunnableLang('bash')).toBe(true)
    expect(isRunnableLang('bash', 'other')).toBe(true)
    expect(isRunnableLang('powershell', 'other')).toBe(false)
    expect(isRunnableLang('powershell')).toBe(false)
  })
  it('detects Windows from the user agent', () => {
    expect(runPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Electron/45.2.3 Safari/537.36')).toBe('win32')
    expect(runPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Electron/45.2.3 Safari/537.36')).toBe('other')
  })
})

describe('PowerShell prompts in console blocks (B10)', () => {
  it('strips PS> and PS <path>> prompts', () => {
    expect(commandText('console', 'PS> git status\nOn branch main\nPS C:\\repo> npm test')).toBe('git status\nnpm test')
  })
  it('keeps the $ behaviour', () => {
    expect(commandText('console', '$ ls\nfoo')).toBe('ls')
    expect(commandText('console', '% pwd\n/x')).toBe('pwd')
  })
})
