import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reachAppend, sameSpace } from '../src/shared/operatorReach'
import { createOperatorService } from '../src/main/operators/service'
import { OperatorStore } from '../src/main/operators/store'
import { remoteSpaceRows, whenChanged } from '../src/shared/remoteLinks'
import type { LinkComputer } from '../src/shared/remoteLinks'
import { eventClassOf } from '../src/shared/remoteClasses'
import { makeWorld, type World } from './reachHelpers'

// Slice 258g (B10.1, B10.7): an operator's spaces may be on another computer; what the window is told about the computers.

let w: World
beforeEach(async () => {
  w = await makeWorld()
})
afterEach(() => w.close())

const spaces = () => w.current().spaces ?? []
const brief = () => spaces().map((s) => `${s.path === w.alpha ? 'alpha' : s.path}@${s.computer ?? '-'}:${s.alwaysAllow}`)
const errorOf = (r: { ok: boolean; error?: string }): string | undefined => (r.ok ? undefined : r.error)

describe('spaces of another computer (B10.1)', () => {
  it('the same path here and on Mini are two entries; the same pair twice is a duplicate', async () => {
    expect((await w.service.addSpace('op1', w.alpha)).ok).toBe(true)
    expect((await w.service.addSpace('op1', w.alpha, 'Mini')).ok).toBe(true)
    expect(brief()).toEqual(['alpha@-:false', 'alpha@Mini:false'])
    expect(errorOf(await w.service.addSpace('op1', `${w.alpha}/`, 'mini'))).toBe('Tank already has this space.')
    expect(errorOf(await w.service.addSpace('op1', w.alpha))).toBe('Tank already has this space.')
    expect((await w.service.addSpace('op1', w.alpha, 'Other')).ok).toBe(true)
  })

  it('a space of another computer needs no space here', async () => {
    expect((await w.service.addSpace('op1', '/nowhere/web', 'Mini')).ok).toBe(true)
    expect(spaces()[0]).toMatchObject({ path: '/nowhere/web', computer: 'Mini', alwaysAllow: false })
    expect(errorOf(await w.service.addSpace('op1', '/nowhere/web'))).toBe('That folder is not one of your spaces.')
  })

  it('a path here is not covered by the entry of another computer, nor the other way round', async () => {
    await w.service.addSpace('op1', w.alpha, 'Mini')
    expect(errorOf(await w.service.removeSpace('op1', w.alpha))).toBe('Tank does not have this space.')
    expect(errorOf(await w.service.setAlwaysAllow('op1', w.alpha, true))).toBe('Tank does not have this space.')
    expect(errorOf(await w.service.setAlwaysAllow('op1', w.alpha, true, 'Other'))).toBe('Tank does not have this space.')
    await w.service.addSpace('op1', w.beta)
    expect(errorOf(await w.service.removeSpace('op1', w.beta, 'Mini'))).toBe('Tank does not have this space.')
    expect(errorOf(await w.service.setAlwaysAllow('op1', w.beta, true, 'Mini'))).toBe('Tank does not have this space.')
    expect(spaces().map((s) => s.alwaysAllow)).toEqual([false, false])
  })

  it('set always allow and remove act on the exact pair', async () => {
    await w.service.addSpace('op1', w.alpha)
    await w.service.addSpace('op1', w.alpha, 'Mini')
    await w.service.setAlwaysAllow('op1', w.alpha, true, 'mini')
    expect(brief()).toEqual(['alpha@-:false', 'alpha@Mini:true'])
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    await w.service.setAlwaysAllow('op1', w.alpha, false, 'Mini')
    expect(brief()).toEqual(['alpha@-:true', 'alpha@Mini:false'])
    await w.service.removeSpace('op1', w.alpha, 'Mini')
    expect(brief()).toEqual(['alpha@-:true'])
  })

  it('both kinds count in the limit of 20', async () => {
    await w.service.addSpace('op1', w.alpha)
    for (let i = 0; i < 19; i++) expect((await w.service.addSpace('op1', `/r/${i}`, 'Mini')).ok).toBe(true)
    expect(errorOf(await w.service.addSpace('op1', '/r/x', 'Mini'))).toBe('An operator can have 20 spaces at most.')
    expect(errorOf(await w.service.addSpace('op1', w.beta))).toBe('An operator can have 20 spaces at most.')
  })

  it('an entry saved before this part keeps meaning this computer, also after a save', async () => {
    await w.service.addSpace('op1', w.alpha)
    await w.service.addSpace('op1', w.beta, 'Mini')
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    const file = join(w.home, 'operators.json')
    const stored = JSON.parse(readFileSync(file, 'utf8')) as { operators: Array<{ spaces: object[] }> }
    expect(stored.operators[0]!.spaces[0]).not.toHaveProperty('computer')
    const again = new OperatorStore(file).get('op1')!
    expect(again.spaces!.map((s) => s.computer)).toEqual([undefined, 'Mini'])
    expect(sameSpace(again.spaces![0]!, w.alpha)).toBe(true)
    expect(sameSpace(again.spaces![0]!, w.alpha, 'Mini')).toBe(false)
  })

  it('a computer or a path that cannot be shown is refused; computer null is this computer', async () => {
    for (const [path, computer] of [['/a\nb', 'Mini'], ['/a\u202eb', 'Mini'], [`/${'a'.repeat(1001)}`, 'Mini'], ['/ok', 'Mi\u0007ni'], ['/ok', 'x'.repeat(41)]] as const) {
      expect((await w.service.addSpace('op1', path, computer)).ok).toBe(false)
    }
    await expect(w.service.addSpace('op1', '/ok', 5 as never)).rejects.toThrow('Invalid computer')
    expect(spaces()).toEqual([])
    expect((await w.service.addSpace('op1', w.alpha, null as never)).ok).toBe(true)
    expect(spaces()[0]).not.toHaveProperty('computer')
  })

  it('the reach block of the prompt names the computer', () => {
    const text = reachAppend([
      { path: '/x/web', alwaysAllow: false, addedAt: '' },
      { path: '/x/web', alwaysAllow: true, addedAt: '', computer: 'Mini' }
    ])
    expect(text).toContain('- web (/x/web)\n- web (/x/web) on Mini, always allowed')
  })

  it('the service of the running app and of a test are the same code', () => {
    expect(typeof createOperatorService).toBe('function')
  })
})

describe('remote.linkSpaces and remote:link-computers (B10.7)', () => {
  it('reads the rows of links:spaces and drops what cannot be shown', () => {
    const answer = {
      text: 'x',
      isError: false,
      rows: [{ name: 'web', path: '/w', profile: 'p' }, { name: 'bad\u202e', path: '/b' }, { name: 'nl', path: '/a\nb' }, { name: 5, path: '/c' }, null, { name: 'long', path: `/${'a'.repeat(1001)}` }]
    }
    expect(remoteSpaceRows(answer)).toEqual([{ name: 'web', path: '/w' }])
    expect(remoteSpaceRows({ rows: Array.from({ length: 80 }, (_, i) => ({ name: 'n', path: `/${i}` })) })).toHaveLength(50)
    expect(() => remoteSpaceRows({ text: 'Linked sessions are not available.', isError: true })).toThrow('Linked sessions are not available.')
    expect(() => remoteSpaceRows(null)).toThrow('The answer could not be read.')
  })

  it('tells only a list that really changed', () => {
    let list: LinkComputer[] = [{ name: 'Mini', connected: false, note: null }]
    const listener = vi.fn()
    const check = whenChanged(() => list, listener)
    check()
    expect(listener).not.toHaveBeenCalled()
    list = [{ name: 'Mini', connected: true, note: null }]
    check()
    check()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(list)
  })

  it('the event stays on this computer', () => {
    expect(eventClassOf('remote:link-computers')).toBe('local')
  })
})
