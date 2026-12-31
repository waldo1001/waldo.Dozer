import { describe, expect, it, vi } from 'vitest'
import { cleanComputerName, resolvePeers, type PeerSource } from '../src/main/remote/peers'
import { createRemoteLinks, type RemoteLinksDeps } from '../src/main/remote/linkCalls'
import { peersChanged, registerLinkEntries, registerLinkSide, remoteLinks } from '../src/main/remote/peersInstance'

/** Slice 258a (B2): which computers this one reaches, and under which name. */
const entry = (id: string, name: string, announced = name): PeerSource => ({ key: `entry:${id}`, kind: 'entry', name, announced, since: 0 })
const client = (key: string, name: string, since = 1): PeerSource => ({ key: `client:${key}`, kind: 'client', name, announced: name, since })
const ENTRIES = [{ name: 'Mini' }, { name: 'Studio' }]

describe('resolvePeers', () => {
  it('a client that announced what an entry announced is that computer', () => {
    const r = resolvePeers([entry('a', 'Mini', 'waldos-mini'), entry('b', 'Studio'), client('c1', 'Waldos-Mini')], ENTRIES)
    expect(r.computers).toEqual([
      { name: 'Mini', connected: true, note: null },
      { name: 'Studio', connected: true, note: null }
    ])
    expect(r.nameOf('client:c1')).toBe('Mini')
    expect(r.nameOf('entry:a')).toBe('Mini')
    expect([...r.reachable.keys()]).toEqual(['mini', 'studio'])
  })

  it('a client named like the label of another computer is not reachable', () => {
    const r = resolvePeers([entry('a', 'Mini', 'waldos-mini'), client('c1', 'mini')], [{ name: 'Mini' }])
    expect([...r.reachable.values()].map((s) => s.key)).toEqual(['entry:a'])
    expect(r.computers).toEqual([
      { name: 'Mini', connected: true, note: null },
      { name: 'mini', connected: false, note: 'Two connected computers are called "mini". Only the first can be reached.' }
    ])
    expect(r.nameOf('client:c1')).toBeNull()
  })

  it('an entry without a source is listed as not connected, then the other clients by name', () => {
    const r = resolvePeers([client('c2', 'zeta', 5), client('c1', 'Alpha', 9)], ENTRIES)
    expect(r.computers).toEqual([
      { name: 'Mini', connected: false, note: null },
      { name: 'Studio', connected: false, note: null },
      { name: 'Alpha', connected: true, note: null },
      { name: 'zeta', connected: true, note: null }
    ])
  })

  it('two clients with the same announced name are one, the newest connection (decision 2819)', () => {
    for (const sources of [[client('c1', 'Laptop', 2), client('c2', 'laptop', 9)], [client('c2', 'laptop', 9), client('c1', 'Laptop', 2)]]) {
      const r = resolvePeers(sources, [])
      expect([...r.reachable.values()].map((s) => s.key)).toEqual(['client:c2'])
      expect(r.computers).toEqual([{ name: 'laptop', connected: true, note: null }])
      // A call that still comes in over the older connection is served under the same name.
      expect(r.nameOf('client:c1')).toBe('laptop')
      expect(r.nameOf('client:c2')).toBe('laptop')
    }
  })

  it('two connections of the same millisecond: the one that came later in the list', () => {
    const r = resolvePeers([client('c1', 'Laptop', 5), client('c2', 'Laptop', 5)], [])
    expect([...r.reachable.values()].map((s) => s.key)).toEqual(['client:c2'])
  })

  it('a client with the name of an entry that is not connected is that entry, one row', () => {
    const r = resolvePeers([client('c1', 'MINI')], [{ name: 'Mini' }])
    expect(r.computers).toEqual([{ name: 'Mini', connected: true, note: null }])
    expect(r.nameOf('client:c1')).toBe('Mini')
  })
})

function port(over: Partial<RemoteLinksDeps> = {}) {
  const state = { sources: [] as PeerSource[] }
  const send = vi.fn(async (): Promise<unknown> => ({ text: 'ok', isError: false }))
  const links = createRemoteLinks({
    sources: () => state.sources,
    entries: () => [{ id: 'a', name: 'Mini' }],
    send,
    setTimer: (fn, ms) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    },
    ...over
  })
  return { links, state, send }
}

describe('the port of the computers (B2.5, B2.7, B3.9)', () => {
  it('find takes any casing and gives the stored name; call goes to that source', async () => {
    const p = port()
    p.state.sources = [entry('a', 'Mini')]
    expect(p.links.find('mini')).toBe('Mini')
    expect(p.links.find('Nope')).toBeNull()
    await expect(p.links.call('MINI', 'list', {})).resolves.toEqual({ text: 'ok', isError: false })
    expect(p.send).toHaveBeenCalledWith('entry:a', 'list', {})
  })

  it('call to an unknown name rejects with the text to call list_sessions', async () => {
    const p = port()
    await expect(p.links.call('Nope', 'list', {})).rejects.toThrow('No computer called "Nope" is connected. Call list_sessions to see the connected computers.')
    expect(p.send).not.toHaveBeenCalled()
  })

  it('an answer { off: true } rejects with the switch text', async () => {
    const p = port({ send: async () => ({ off: true }) })
    p.state.sources = [entry('a', 'Mini')]
    await expect(p.links.call('Mini', 'list', {})).rejects.toThrow('Mini does not let other computers reach its sessions. Turn on "Let sessions on my other computers reach sessions here" in its Settings.')
  })

  it('onUp is told on the first source and again after none, not for a second source', () => {
    const p = port()
    const up: string[] = []
    const off = p.links.onUp((name) => up.push(name))
    p.state.sources = [entry('a', 'Mini')]
    p.links.refresh()
    p.state.sources = [entry('a', 'Mini'), client('c1', 'Mini')]
    p.links.refresh()
    expect(up).toEqual(['Mini'])
    p.state.sources = []
    p.links.refresh()
    p.state.sources = [entry('a', 'Mini')]
    p.links.refresh()
    expect(up).toEqual(['Mini', 'Mini'])
    off()
    p.state.sources = []
    p.links.refresh()
    p.state.sources = [entry('a', 'Mini')]
    p.links.refresh()
    expect(up).toHaveLength(2)
  })

  it('a call over an entry connection that is not live yet is served under the label', () => {
    expect(port().links.nameOf('entry:a')).toBe('Mini')
  })
})

describe('a change of the connection in use (B4.8, decision 2816)', () => {
  it('onUp is told again when another source takes over, and when the same key has a later since', () => {
    const p = port()
    const up: string[] = []
    p.links.onUp((name) => up.push(name))
    p.state.sources = [client('c1', 'Laptop', 1)]
    p.links.refresh()
    p.links.refresh()
    expect(up).toEqual(['Laptop'])
    // A newer connection while the old one still lives takes over at once.
    p.state.sources = [client('c1', 'Laptop', 1), client('c2', 'Laptop', 2)]
    p.links.refresh()
    expect(up).toEqual(['Laptop', 'Laptop'])
    p.state.sources = [client('c2', 'Laptop', 3)]
    p.links.refresh()
    expect(up).toHaveLength(3)
  })

  it('peersInstance: the watch side and then the client side carry one entry: a new since, and onUp again', () => {
    let watching = true
    const source = (since: number): PeerSource[] => [{ key: 'entry:a', kind: 'entry', name: 'Mini', announced: 'mini', since }]
    const send = async (): Promise<unknown> => undefined
    registerLinkEntries(() => [{ id: 'a', name: 'Mini' }])
    registerLinkSide('watch', { sources: () => (watching ? source(0) : []), send })
    registerLinkSide('client', { sources: () => source(0), send })
    const up: string[] = []
    const off = remoteLinks().onUp((name) => up.push(name))
    peersChanged()
    peersChanged()
    expect(up).toEqual(['Mini'])
    watching = false
    peersChanged()
    expect(up).toEqual(['Mini', 'Mini'])
    peersChanged()
    expect(up).toHaveLength(2)
    off()
  })
})

describe('the newest connection of a computer wins (decision 2819)', () => {
  it('calls go to the newest; when it drops while the older one lives, the older one is used again', async () => {
    const p = port({ entries: () => [] })
    const up: string[] = []
    p.links.onUp((name) => up.push(name))
    p.state.sources = [client('c1', 'Laptop', 1)]
    p.links.refresh()
    p.state.sources = [client('c1', 'Laptop', 1), client('c2', 'Laptop', 2)]
    p.links.refresh()
    await p.links.call('Laptop', 'list', {})
    expect(p.send).toHaveBeenLastCalledWith('client:c2', 'list', {})
    p.state.sources = [client('c1', 'Laptop', 1)]
    p.links.refresh()
    await p.links.call('Laptop', 'list', {})
    expect(p.send).toHaveBeenLastCalledWith('client:c1', 'list', {})
    expect(up).toEqual(['Laptop', 'Laptop', 'Laptop'])
  })
})

describe('cleanComputerName (B4.9, decision 2817)', () => {
  it('removes control characters and lone surrogates, trims, cuts at 40 code points', () => {
    expect(cleanComputerName(' Mac\nmini\u0007\u009f ')).toBe('Macmini')
    expect(cleanComputerName(`${'a'.repeat(39)}\u{1F600}b`)).toBe(`${'a'.repeat(39)}\u{1F600}`)
    expect(cleanComputerName('Mi\ud800ni')).toBe('Mini')
    for (const name of ['', '   ', '\u0001\n', undefined, 5]) expect(cleanComputerName(name)).toBe('Unnamed computer')
  })

  it('removes the bidi controls of B6.3 and the two line separators (slice 258d, B7.6)', () => {
    const bidi = ['\u061c', '\u200e', '\u200f', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069', '\u2028', '\u2029']
    expect(cleanComputerName(`M${bidi.join('n')}i`)).toBe(`M${'n'.repeat(bidi.length - 1)}i`)
    for (const mark of bidi) expect(cleanComputerName(`Mi${mark}ni`)).toBe('Mini')
    expect(cleanComputerName(bidi.join(''))).toBe('Unnamed computer')
  })
})
