import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteStatus } from '../src/shared/remote'
import { nestedHeader, type NestedFrom } from '../src/shared/nestedSessions'

const api = vi.hoisted(() => ({
  remote: { supported: true, hosts: vi.fn(), status: vi.fn(), addHost: vi.fn(), removeHost: vi.fn() },
  sessions: { list: vi.fn() },
  settings: { get: vi.fn(), update: vi.fn() }
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { ...api, on: () => () => undefined } }))

import { Markdown } from '../src/renderer/src/chat/Markdown'
import { NestedMessageView } from '../src/renderer/src/nested/NestedMessage'
import { OpenSessionLinkContext, sessionLinkAnchor } from '../src/renderer/src/sessionLinks/openSessionLink'
import { remarkSessionLinks } from '../src/renderer/src/sessionLinks/remarkSessionLinks'
import { openComputerLink, sessionLinkOpener } from '../src/renderer/src/sessionLinks/SessionLinkProvider'
import { LinksSwitchView } from '../src/renderer/src/remote/LinksSwitch'

// Slice 258h (B11.2 to B11.4): the block of a message from another computer, links with a computer, the switch in Remote hosts.
const ID = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const LINK = `dozer://session/${ID}`
const from: NestedFrom = { direction: 'peer', sessionId: ID, title: 'Fix tests', computer: 'Mini' }

type Anchor = ReactElement<{ onClick?: (e: { preventDefault(): void }) => void; title?: string; href?: string; children?: ReactNode }>
function anchors(node: ReactNode, out: Anchor[] = []): Anchor[] {
  if (Array.isArray(node)) node.forEach((n) => anchors(n, out))
  else if (isValidElement(node)) {
    const el = node as Anchor
    if (el.type === 'a') out.push(el)
    anchors(el.props.children, out)
  }
  return out
}
const click = (a: Anchor): void => a.props.onClick!({ preventDefault: () => undefined })

describe('the block of a message from another computer (B11.2)', () => {
  it('shows on <computer> after the title, and a click on the title names the computer', () => {
    const open = vi.fn()
    const tree = NestedMessageView({ from, text: `${nestedHeader(from)}\nhello`, open })
    const out = renderToStaticMarkup(tree)
    expect(out).toMatch(/Fix tests<\/a> on Mini/)
    const [link] = anchors(tree)
    click(link!)
    expect(open).toHaveBeenCalledWith(ID, 'Mini')
    expect(link!.props.title).toBe('Open this session on Mini')
    expect(link!.props.href).toBe(`${LINK}@Mini`)
  })

  it('without a context the title and the computer are plain text; without a computer nothing is added', () => {
    expect(renderToStaticMarkup(NestedMessageView({ from, text: 'x', open: null }))).toMatch(/Fix tests<\/span> on Mini/)
    const local: NestedFrom = { direction: 'peer', sessionId: ID, title: 'Fix tests' }
    const open = vi.fn()
    const tree = NestedMessageView({ from: local, text: 'x', open })
    expect(renderToStaticMarkup(tree)).not.toContain(' on ')
    click(anchors(tree)[0]!)
    expect(open.mock.calls).toEqual([[ID]])
  })
})

describe('links with a computer in a message (B11.3)', () => {
  const render = (text: string): string => renderToStaticMarkup(createElement(OpenSessionLinkContext.Provider, { value: () => undefined }, createElement(Markdown, { text })))

  it('remarkSessionLinks makes one link node of the whole link, token included', () => {
    const tree = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: `see ${LINK}@Mac%20mini. and ${LINK} and ${LINK}@%00 too` }] }] }
    remarkSessionLinks()(tree)
    const nodes = tree.children[0]!.children as Array<{ type: string; url?: string; value?: string }>
    expect(nodes.filter((n) => n.type === 'link').map((n) => n.url)).toEqual([`${LINK}@Mac%20mini`, LINK])
    expect(nodes.map((n) => n.value ?? n.url).join('')).toBe(`see ${LINK}@Mac%20mini. and ${LINK} and ${LINK}@%00 too`)
  })

  it('a link in running text, a Markdown link and inline code are clickable with their tooltip', () => {
    for (const text of [`see ${LINK}@Mac%20mini now`, `[the other](${LINK}@Mac%20mini)`]) {
      const out = render(text)
      expect(out).toContain(`href="${LINK}@Mac%20mini"`)
      expect(out).toContain('title="Open this session on Mac mini"')
      expect(out.match(/<a /g)).toHaveLength(1)
    }
    const code = render(`\`${LINK}@Mini\``)
    expect(code).toContain('role="button"')
    expect(code).toContain('title="Open this session on Mini"')
    expect(render(`\`${LINK}\``)).toContain('title="Open this session"')
  })

  it('a link whose computer cannot be read is not clickable', () => {
    for (const text of [`see ${LINK}@%00`, `\`${LINK}@%ZZ\``, `[x](${LINK}@%00)`]) {
      const out = render(text)
      expect(out).not.toContain('Open this session')
      expect(out).not.toContain(`href="${LINK}`)
    }
  })

  it('the anchor hands the computer on', () => {
    const open = vi.fn()
    click(sessionLinkAnchor(open, ID, 'x', undefined, 'Mini') as Anchor)
    expect(open).toHaveBeenCalledWith(ID, 'Mini')
  })
})

describe('openComputerLink (B11.3)', () => {
  const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({ supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0, ...over })
  beforeEach(() => {
    api.sessions.list.mockReset()
    api.remote.hosts.mockResolvedValue([{ id: 'h1', name: 'Mac mini', target: 'me@mini' }])
    api.remote.status.mockResolvedValue(status())
  })

  it('opens the session of the Remote hosts entry with that label, ignoring case', async () => {
    const select = vi.fn()
    await openComputerLink(select, ID, 'mac MINI')
    expect(select).toHaveBeenCalledWith({ kind: 'remote-session', hostId: 'h1', sessionId: ID })
  })

  it('a computer that is not under Remote hosts does nothing, and no session of this computer is looked up', async () => {
    const select = vi.fn()
    await openComputerLink(select, ID, 'Laptop')
    expect(select).not.toHaveBeenCalled()
    expect(api.sessions.list).not.toHaveBeenCalled()
  })

  it('a session of the host the window shows is a normal session route', async () => {
    api.remote.status.mockResolvedValue(status({ state: 'attached', showsHost: true, hostId: 'h1', name: 'Mac mini' }))
    const select = vi.fn()
    await openComputerLink(select, ID, 'Mac mini')
    expect(select).toHaveBeenCalledWith({ kind: 'session', sessionId: ID })
  })
})

describe('the switch in Remote hosts (B11.4)', () => {
  const view = (on: boolean | null, error: string | null = null): string => renderToStaticMarkup(createElement(LinksSwitchView, { on, error, onToggle: () => undefined }))

  it('has the label and the hint, checked when on', () => {
    const out = view(true)
    expect(out).toContain('Let sessions on my other computers reach sessions here')
    expect(out).toContain('Sessions on a connected computer can list, message, read and start sessions on this one. The card shows in the session that asks.')
    expect(out).toContain('checked=""')
    expect(view(false)).not.toContain('checked=""')
  })

  it('is disabled until the setting is read, and shows an error', () => {
    expect(view(null)).toContain('disabled=""')
    expect(view(true, 'Could not save the setting: no')).toContain('Could not save the setting: no')
  })
})

describe('sessionLinkOpener (B11.3, the wiring of the provider)', () => {
  beforeEach(() => {
    api.remote.hosts.mockReset().mockResolvedValue([{ id: 'h1', name: 'Mini', target: 'test@mini' }])
    api.remote.status.mockReset().mockResolvedValue({ showsHost: false, hostId: null })
    api.sessions.list.mockReset().mockResolvedValue([{ id: ID, status: 'idle' }])
  })

  it('a link with a computer opens it there and never asks this side, also for an unknown computer', async () => {
    const select = vi.fn()
    const selectSession = vi.fn()
    const open = sessionLinkOpener(select, selectSession)
    open(ID, 'Mini')
    await vi.waitFor(() => expect(select).toHaveBeenCalledWith({ kind: 'remote-session', hostId: 'h1', sessionId: ID }))
    open(ID, 'Laptop')
    await vi.waitFor(() => expect(api.remote.hosts).toHaveBeenCalledTimes(2))
    await new Promise((r) => setTimeout(r, 0))
    expect(select).toHaveBeenCalledTimes(1)
    expect(api.sessions.list).not.toHaveBeenCalled()
    expect(selectSession).not.toHaveBeenCalled()
  })

  it('a link without one selects the session of this side', async () => {
    const select = vi.fn()
    const selectSession = vi.fn()
    sessionLinkOpener(select, selectSession)(ID, null)
    await vi.waitFor(() => expect(selectSession).toHaveBeenCalledWith(ID))
    expect(api.remote.hosts).not.toHaveBeenCalled()
  })
})
