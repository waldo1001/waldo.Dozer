import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { stripHandoverBlock, wrapHandover } from '../src/main/handover/copilot'
import { renderNotice, splitNotice } from '../src/main/nested/notice'
import { ProfileStore } from '../src/main/profiles/store'
import { splitMessageNotice } from '../src/main/sessionLinks/messages'
import { remarkSessionLinks } from '../src/renderer/src/sessionLinks/remarkSessionLinks'
import { nestedHeader, parseNestedHeader } from '../src/shared/nestedSessions'
import { findSessionLinks, parseSessionLink, sessionLinkOf, SESSION_LINK_PREFIX } from '../src/shared/sessionLinks'

// Slice 190e (P3, decision 2139): the app writes only Dozer names and still reads every old one. Every line that spells an old name ends in `// old name`
// or sits in this file, which tests/oldName.test.ts lists with its reason.

const A = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const B = '11111111-2222-4333-8444-555555555555'
const OLD_LINK = (id: string): string => `claunes://session/${id}`

describe('session links', () => {
  it('a link is written as dozer://session/<id>', () => {
    expect(SESSION_LINK_PREFIX).toBe('dozer://session/')
    expect(sessionLinkOf(A)).toBe(`dozer://session/${A}`)
  })

  it('both forms parse to the id; anything else is null', () => {
    expect(parseSessionLink(`dozer://session/${A}`)).toBe(A)
    expect(parseSessionLink(OLD_LINK(A))).toBe(A)
    expect(parseSessionLink(`claunes://session/${A.toUpperCase()}`)).toBeNull()
    expect(parseSessionLink(`dozer://session/${A}0`)).toBeNull()
    expect(parseSessionLink(`see ${OLD_LINK(A)}`)).toBeNull()
  })

  it('both forms are found in running text, once per id, in order', () => {
    const text = `first ${OLD_LINK(A)}, then (dozer://session/${B}) and again dozer://session/${A} and ${OLD_LINK(B)}.`
    expect(findSessionLinks(text)).toEqual([A, B])
    expect(findSessionLinks(`${OLD_LINK(A)}0`)).toEqual([])
  })

  it('remarkSessionLinks turns an old link in a text into a link node, and a new one too', () => {
    type Node = { type: string; value?: string; url?: string; children?: Node[] }
    const tree: Node = { type: 'paragraph', children: [{ type: 'text', value: `a ${OLD_LINK(A)} b dozer://session/${B} c` }] }
    remarkSessionLinks()(tree)
    expect(tree.children?.map((n) => n.type)).toEqual(['text', 'link', 'text', 'link', 'text'])
    expect(tree.children?.[1]).toMatchObject({ type: 'link', url: OLD_LINK(A) })
    expect(tree.children?.[3]).toMatchObject({ type: 'link', url: `dozer://session/${B}` })
    expect(tree.children?.[2]).toEqual({ type: 'text', value: ' b ' })
  })
})

describe('the header of a session message', () => {
  it('is written as [Dozer] From ... dozer://session/<id>', () => {
    expect(nestedHeader({ direction: 'child', sessionId: A, title: 'T' })).toBe(`[Dozer] From nested session "T" dozer://session/${A}`)
  })

  it('an old header still parses, a new one too', () => {
    const old = parseNestedHeader(`[Claunes] From nested session "T" ${OLD_LINK(A)}\nbody`) // old name
    expect(old).toEqual({ from: { direction: 'child', sessionId: A, title: 'T' }, body: 'body' })
    const fresh = parseNestedHeader(`[Dozer] From parent session "U" dozer://session/${B}\nbody`)
    expect(fresh).toEqual({ from: { direction: 'parent', sessionId: B, title: 'U' }, body: 'body' })
  })

  it('an old notice and an old message notice still split into title and outcome', () => {
    expect(splitNotice(`[Claunes] From nested session "T" ${OLD_LINK(A)}\nThe task you gave it finished.\nLast reply:\nok`)).toEqual({ title: 'T', outcome: 'finished' }) // old name
    expect(splitMessageNotice(`[Claunes] From session "T" ${OLD_LINK(A)}\nThe turn after your message finished.\nLast reply:\nok`)).toEqual({ title: 'T', outcome: 'finished' }) // old name
    const made = renderNotice({ id: A, title: 'T' }, 'finished', [])
    expect(made.startsWith('[Dozer] From nested session')).toBe(true)
    expect(splitNotice(made)).toEqual({ title: 'T', outcome: 'finished' })
  })
})

describe('the handover block', () => {
  it('is written with <dozer-handover> tags and stripped again', () => {
    const wrapped = wrapHandover('earlier chat', 'next question')
    expect(wrapped.startsWith('<dozer-handover>\n')).toBe(true)
    expect(stripHandoverBlock(wrapped)).toBe('next question')
  })

  it('an old block is stripped too', () => {
    expect(stripHandoverBlock('<claunes-handover>\nearlier chat\n</claunes-handover>\n\nnext question')).toBe('next question') // old name
  })
})

describe('profiles.json of an old install', () => {
  let home: string
  let file: string
  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-old-names-')))
    file = join(home, 'profiles.json')
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))

  it('a stored grant of the browser tools is read under the new server name, once', () => {
    const store = new ProfileStore(file, { env: { DOZER_HOME: home } })
    const account = store.createAccount({ label: 'Test-Old-Grants' })
    const doc = JSON.parse(readFileSync(file, 'utf8')) as { accounts: { id: string; alwaysAllowedTools?: string[] }[] }
    doc.accounts[0]!.alwaysAllowedTools = ['mcp__claunes-browser__click', 'mcp__dozer-browser__click', 'mcp__other__x'] // old name
    writeFileSync(file, JSON.stringify(doc))
    const reloaded = new ProfileStore(file, { env: { DOZER_HOME: home } })
    expect(reloaded.getAccount(account.id)?.alwaysAllowedTools).toEqual(['mcp__dozer-browser__click', 'mcp__other__x'])
  })

  it('a profile that turned the Claunes tools off keeps them off', () => {
    const store = new ProfileStore(file, { env: { DOZER_HOME: home } })
    const account = store.createAccount({ label: 'Test-Old-Tools' })
    const profile = store.create({ name: 'Test-Tools', color: '#123456', icon: 'x', accountId: account.id })
    const doc = JSON.parse(readFileSync(file, 'utf8')) as { profiles: Record<string, unknown>[] }
    doc.profiles[0]!['claunesTools'] = false // old name
    writeFileSync(file, JSON.stringify(doc))
    const reloaded = new ProfileStore(file, { env: { DOZER_HOME: home } })
    expect(reloaded.get(profile.id)?.dozerTools).toBe(false)
    expect(Object.keys(reloaded.get(profile.id) ?? {})).not.toContain('claunesTools') // old name
  })
})
