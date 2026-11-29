import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { API_GROUPS } from '../src/shared/ipc'
import { CHANNEL_LISTS, EVENT_LISTS, classOf, eventClassOf } from '../src/shared/remoteClasses'

// typescript 7 (pinned) ships no compiler API (only `version`), so the contract is read as text: `ClaunesApi` groups at two spaces,
// methods at four, `ClaunesEvents` keys at two (the file's layout, which the typecheck keeps honest).
const text = readFileSync(join(__dirname, '../src/shared/contracts.ts'), 'utf8')

function block(start: string): string[] {
  const lines = text.split('\n')
  const from = lines.findIndex((l) => l.startsWith(start))
  expect(from, start).toBeGreaterThan(-1)
  const to = lines.findIndex((l, i) => i > from && l === '}')
  return lines.slice(from + 1, to)
}

function apiChannels(): string[] {
  const out: string[] = []
  let group: string | null = null
  for (const line of block('export interface ClaunesApi {')) {
    const open = /^ {2}(\w+): \{$/.exec(line)
    if (open) group = open[1]!
    else if (line === '  }') group = null
    else if (group) {
      const method = /^ {4}(\w+)[(<]/.exec(line)
      if (method) out.push(`${group}:${method[1]}`)
    }
  }
  return out
}

function eventNames(): string[] {
  return block('export interface ClaunesEvents {').flatMap((line) => {
    const key = /^ {2}'([^']+)':/.exec(line)
    return key ? [key[1]!] : []
  })
}

describe('every method and event has a class on purpose (122c, B4)', () => {
  it('reads the contract', () => {
    expect(apiChannels().length).toBeGreaterThan(100)
    expect(eventNames().length).toBeGreaterThan(20)
    expect(apiChannels()).toContain('sessions:send')
    expect(eventNames()).toContain('session:summary')
  })

  it('every <group>:<method> of ClaunesApi has a class without throwing', () => {
    for (const channel of apiChannels()) expect(() => classOf(channel), channel).not.toThrow()
  })

  it('every group of the contract is an API group', () => {
    const groups = new Set(apiChannels().map((c) => c.split(':')[0]))
    for (const group of groups) expect(API_GROUPS as readonly string[], group).toContain(group)
  })

  it('every key of ClaunesEvents is in one of the three event lists', () => {
    const listed = [...EVENT_LISTS.local, ...EVENT_LISTS.off, ...EVENT_LISTS.forwarded]
    for (const event of eventNames()) expect(listed, event).toContain(event)
  })

  it('no listed name is missing from the contract, and no name is in two lists', () => {
    const channels = apiChannels()
    const groups = new Set(channels.map((c) => c.split(':')[0]))
    const all = [...CHANNEL_LISTS.local, ...CHANNEL_LISTS.off, ...CHANNEL_LISTS.variant, ...CHANNEL_LISTS.forwarded]
    for (const entry of all) {
      if (entry.endsWith(':*')) expect(groups, entry).toContain(entry.slice(0, -2))
      else expect(channels, entry).toContain(entry)
    }
    expect(new Set(all).size).toBe(all.length)
    const events = new Set(eventNames())
    const listedEvents = [...EVENT_LISTS.local, ...EVENT_LISTS.off, ...EVENT_LISTS.forwarded]
    for (const event of listedEvents) expect(events, event).toContain(event)
    expect(new Set(listedEvents).size).toBe(listedEvents.length)
    for (const event of events) expect(['local', 'off', 'forwarded']).toContain(eventClassOf(event))
  })
})
