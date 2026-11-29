import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { offTitle } from '../src/renderer/src/remote/remoteModel'
import type { RemoteStatus } from '../src/shared/remote'

const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({ supported: true, state: 'attached', showsHost: true, hostId: 'a', name: 'Mini', error: null, detail: null, localWaiting: 0, ...over })
const src = (rel: string): string => readFileSync(join(__dirname, '..', 'src', 'renderer', 'src', rel), 'utf8')

describe('off buttons (122e, B5.4)', () => {
  it('offTitle names the host while the window shows it, else null', () => {
    expect(offTitle(status())).toBe('Not available on Mini.')
    expect(offTitle(status({ state: 'reconnecting' }))).toBe('Not available on Mini.')
    expect(offTitle(status({ state: 'detached', showsHost: false, hostId: null, name: null }))).toBeNull()
    expect(offTitle(status({ state: 'connecting', showsHost: false }))).toBeNull()
    expect(offTitle(null)).toBeNull()
  })

  it('every control of B5.4 asks offTitle', () => {
    for (const file of [
      'panel/files/FilesTab.tsx',
      'panel/overview/OverviewTab.tsx',
      'spaces/SpacesSection.tsx',
      'diff/DiffApp.tsx',
      'chat/codex/pictureView.ts',
      'accounts/AccountScreen.tsx',
      'accounts/LoginSheet.tsx',
      'accounts/CodexLoginSheet.tsx',
      'accounts/CopilotLoginSheet.tsx'
    ]) {
      expect(src(file), file).toContain('offTitle(')
    }
  })

  it('FolderActionItem takes a disabledTitle, the browser tab says where it runs, the login sheets point to the host', () => {
    expect(src('spaces/FolderActionItem.tsx')).toContain('disabledTitle')
    expect(src('browser/BrowserTab.tsx')).toContain('The built-in browser of this session runs on')
    for (const file of ['accounts/LoginSheet.tsx', 'accounts/CodexLoginSheet.tsx', 'accounts/CopilotLoginSheet.tsx', 'accounts/AccountScreen.tsx']) {
      expect(src(file), file).toContain('itself.')
    }
  })

  it('the New session dialog browses the host and the picker attaches by value', () => {
    expect(src('overview/NewSessionDialog.tsx')).toContain('RemoteFolderPicker')
    expect(src('chat/useAttachments.ts')).toContain('pickFilesByValue')
  })

  it('the attached pick clears an earlier error once the files arrived (item 5)', () => {
    const text = src('chat/useAttachments.ts')
    const after = text.slice(text.indexOf('await api.sessions.pickFilesByValue()'))
    expect(after.slice(0, after.indexOf('return')).includes('setError(null)')).toBe(true)
  })
})
