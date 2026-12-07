import { execFileSync } from 'node:child_process'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectorView, LoginCommandsResult } from '../src/shared/contracts'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    panel: { copyLoginCommands: vi.fn(), connectors: vi.fn(), reconnect: vi.fn() },
    extensions: { copyLoginCommands: vi.fn() },
    on: () => () => undefined
  }
}))

import {
  COPY_LOGIN_BUTTON,
  COPY_LOGIN_IPC_FAILED,
  COPY_LOGIN_PANEL_TEXT,
  COPY_LOGIN_SECRETS,
  copyLoginLabel,
  createCopyLoginController,
  type CopyLoginState
} from '../src/renderer/src/accounts/copyLogin'
import { CopyLoginButton } from '../src/renderer/src/accounts/CopyLoginButton'
import { COPIED_MS } from '../src/renderer/src/sessionLinks/CopyLinkItem'
import { ConnectorHint } from '../src/renderer/src/panel/overview/Connectors'
import { claudeAiHint, connectorHint, NEEDS_AUTH_CODEX, NEEDS_AUTH_FALLBACK, NEEDS_AUTH_PLUGIN, signInHint } from '../src/renderer/src/panel/overview/ConnectorsModel'

// Slice 154b: the Copy login commands button, the controller behind it and the hint of a `needs-auth` row.
const row = (over: Partial<ConnectorView>): ConnectorView => ({ name: 'srv', state: 'needs-auth', source: null, tools: [], error: null, ...over })
const COPY = { kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT }

describe('connectorHint: copy-login (B6.5)', () => {
  it('a needs-auth row of this account or dynamic gives the copy-login hint on Mac, with or without a config dir', () => {
    for (const source of ['this account', 'dynamic']) {
      expect(connectorHint(row({ source }), '/cfg', null, false, false)).toEqual(COPY)
      expect(connectorHint(row({ source }), null, null, false, false)).toEqual(COPY)
    }
  })

  it('the same rows on Windows give NEEDS_AUTH_FALLBACK', () => {
    for (const source of ['this account', 'dynamic']) {
      expect(connectorHint(row({ source }), '/cfg', null, false, true)).toBe(NEEDS_AUTH_FALLBACK)
      expect(connectorHint(row({ source }), null, null, false, true)).toBe(NEEDS_AUTH_FALLBACK)
    }
  })

  it('project, local, plugin, claudeai and Codex keep today\'s results', () => {
    expect(connectorHint(row({ source: 'project' }), '/cfg', null, false, false)).toBe(signInHint('srv'))
    expect(connectorHint(row({ source: 'local' }), null, null, false, false)).toBe(signInHint('srv'))
    expect(connectorHint(row({ source: 'plugin' }), '/cfg', null, false, false)).toBe(NEEDS_AUTH_PLUGIN)
    expect(connectorHint(row({ source: 'claudeai' }), '/cfg', 'a@b.c', false, false)).toBe(claudeAiHint('a@b.c'))
    expect(connectorHint(row({ source: 'this account' }), '/cfg', null, true, false)).toBe(NEEDS_AUTH_CODEX)
  })

  it('the panel text is the literal of the spec', () => {
    expect(COPY_LOGIN_BUTTON).toBe('Copy login commands')
    expect(COPY_LOGIN_PANEL_TEXT).toBe(
      'This server asks for a login. Click Copy login commands, paste them in a terminal (Terminal app or the Terminal tab), and finish the login in the browser. Then click Reconnect.'
    )
  })
})

describe('copyLoginLabel (B6.2)', () => {
  it('copied, failed and idle', () => {
    expect(copyLoginLabel('copied')).toBe('Copied')
    expect(copyLoginLabel('failed')).toBe('Could not copy')
    expect(copyLoginLabel('idle')).toBe(COPY_LOGIN_BUTTON)
  })
})

describe('createCopyLoginController (B6.3)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  type Seen = { state: CopyLoginState; error: string | null; secrets: boolean }
  function setup(run: () => Promise<LoginCommandsResult>): { seen: Seen[]; controller: ReturnType<typeof createCopyLoginController>; last: () => Seen } {
    const seen: Seen[] = []
    const controller = createCopyLoginController({ run, onState: (state, detail) => seen.push({ state, ...detail }) })
    return { seen, controller, last: () => seen[seen.length - 1] as Seen }
  }

  it('ok without secrets: copied, then idle after COPIED_MS, secrets false', async () => {
    const { seen, controller, last } = setup(async () => ({ ok: true, secrets: false }))
    await controller.copy()
    expect(last()).toEqual({ state: 'copied', error: null, secrets: false })
    vi.advanceTimersByTime(COPIED_MS - 1)
    expect(last().state).toBe('copied')
    vi.advanceTimersByTime(1)
    expect(last()).toEqual({ state: 'idle', error: null, secrets: false })
    expect(seen.some((s) => s.secrets)).toBe(false)
  })

  it('ok with secrets: secrets stays true after idle', async () => {
    const { controller, last } = setup(async () => ({ ok: true, secrets: true }))
    await controller.copy()
    expect(last()).toEqual({ state: 'copied', error: null, secrets: true })
    vi.advanceTimersByTime(COPIED_MS)
    expect(last()).toEqual({ state: 'idle', error: null, secrets: true })
  })

  it('a refusal: failed with the error, idle after COPIED_MS with the error kept, the next click clears it', async () => {
    let result: LoginCommandsResult = { ok: false, error: 'E' }
    const { controller, last } = setup(async () => result)
    await controller.copy()
    expect(last()).toEqual({ state: 'failed', error: 'E', secrets: false })
    vi.advanceTimersByTime(COPIED_MS)
    expect(last()).toEqual({ state: 'idle', error: 'E', secrets: false })
    result = { ok: true, secrets: false }
    const second = controller.copy()
    expect(last().error).toBeNull()
    await second
    expect(last()).toEqual({ state: 'copied', error: null, secrets: false })
  })

  it('a rejected run: failed with COPY_LOGIN_IPC_FAILED; a click during a pending run calls run once', async () => {
    let calls = 0
    let reject: (e: Error) => void = () => undefined
    const { controller, last } = setup(
      () =>
        new Promise<LoginCommandsResult>((_, rej) => {
          calls += 1
          reject = rej
        })
    )
    const first = controller.copy()
    const second = controller.copy()
    expect(calls).toBe(1)
    reject(new Error('boom'))
    await first
    await second
    expect(calls).toBe(1)
    expect(last()).toEqual({ state: 'failed', error: COPY_LOGIN_IPC_FAILED, secrets: false })
  })

  it('dispose cancels the timer and ignores a result still on its way', async () => {
    let resolve: (r: LoginCommandsResult) => void = () => undefined
    const { seen, controller } = setup(() => new Promise<LoginCommandsResult>((res) => (resolve = res)))
    const pending = controller.copy()
    controller.dispose()
    const before = seen.length
    resolve({ ok: true, secrets: true })
    await pending
    vi.advanceTimersByTime(COPIED_MS * 2)
    expect(seen.length).toBe(before)
  })
})

describe('CopyLoginButton (B6.4)', () => {
  const run = async (): Promise<LoginCommandsResult> => ({ ok: true, secrets: false })

  it('shows the label and, with knownSecrets, the secrets line', () => {
    const html = renderToStaticMarkup(createElement(CopyLoginButton, { run, knownSecrets: true }))
    expect(html).toContain('Copy login commands')
    expect(html).toContain(COPY_LOGIN_SECRETS.replace(/'/g, '&#x27;'))
  })

  it('without knownSecrets there is no secrets line and no error line', () => {
    const html = renderToStaticMarkup(createElement(CopyLoginButton, { run }))
    expect(html).toContain('Copy login commands')
    expect(html).not.toContain(COPY_LOGIN_SECRETS.replace(/'/g, '&#x27;'))
    expect(html).not.toContain('role="alert"')
  })
})

describe('the Connectors hint of a needs-auth row (B6.5)', () => {
  const view = (over: Partial<ConnectorView>, windows = false): string =>
    renderToStaticMarkup(createElement(ConnectorHint, { sessionId: 's1', row: row(over), configDir: '/cfg', account: null, codex: false, windows }))

  it('a this-account row holds the panel text and the button, and no add-json or <json>', () => {
    const html = view({ source: 'this account' })
    expect(html).toContain(COPY_LOGIN_PANEL_TEXT)
    expect(html).toContain('Copy login commands</button>')
    expect(html).not.toContain('add-json')
    expect(html).not.toContain('&lt;json&gt;')
  })

  it('on Windows it is the plain fallback text without a button', () => {
    const html = view({ source: 'dynamic' }, true)
    expect(html).toContain(NEEDS_AUTH_FALLBACK)
    expect(html).not.toContain('<button')
  })

  it('other sources show their text and no copy button', () => {
    expect(view({ source: 'project' })).not.toContain('Copy login commands')
    expect(view({ source: 'plugin' })).toContain(NEEDS_AUTH_PLUGIN)
  })
})

describe('no add-json text in the renderer', () => {
  it('git grep add-json -- src/renderer prints nothing', () => {
    let out = ''
    try {
      out = execFileSync('git', ['grep', '-n', 'add-json', '--', 'src/renderer'], { encoding: 'utf8' })
    } catch (e) {
      // git grep exits 1 when nothing matches.
      expect((e as { status?: number }).status).toBe(1)
    }
    expect(out).toBe('')
  })
})
