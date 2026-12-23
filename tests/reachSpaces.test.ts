import { afterEach, describe, expect, it } from 'vitest'
import { NOW, makeWorld, type World } from './reachHelpers'

// Slice 212a (B1): the spaces of an operator in the service, and what Remove does to its schedules.

let w: World
afterEach(() => w?.close())

describe('addSpace', () => {
  it('refuses a path that is no space, and a hidden space the same', async () => {
    w = await makeWorld()
    expect(await w.service.addSpace('op1', '/nowhere')).toEqual({ ok: false, error: 'That folder is not one of your spaces.' })
    expect(await w.service.addSpace('op1', w.hidden)).toEqual({ ok: false, error: 'That folder is not one of your spaces.' })
    expect(w.emitted).toHaveLength(0)
  })

  it('adds the space with alwaysAllow false, emits, and refuses a second add and the 21st space', async () => {
    w = await makeWorld()
    const first = await w.service.addSpace('op1', `${w.alpha}/`)
    expect(first.ok && first.operator.spaces).toEqual([{ path: w.alpha, alwaysAllow: false, addedAt: NOW.toISOString() }])
    expect(w.emitted).toHaveLength(1)
    expect(await w.service.addSpace('op1', w.alpha)).toEqual({ ok: false, error: 'Tank already has this space.' })
    // Fill the list to 20 with entries stored directly, then the 21st add is refused.
    const filler = Array.from({ length: 19 }, (_, i) => ({ path: `/filler/${i}`, alwaysAllow: false, addedAt: 't' }))
    w.store.patch('op1', { spaces: [...(w.current().spaces ?? []), ...filler] })
    expect(await w.service.addSpace('op1', w.beta)).toEqual({ ok: false, error: 'An operator can have 20 spaces at most.' })
  })

  it('an operator that was removed answers This operator was removed.', async () => {
    w = await makeWorld()
    await w.service.remove('op1')
    expect(await w.service.addSpace('op1', w.alpha)).toEqual({ ok: false, error: 'This operator was removed.' })
  })
})

describe('removeSpace and setAlwaysAllow', () => {
  it('removeSpace of an unlisted path says so; a listed one is removed', async () => {
    w = await makeWorld()
    expect(await w.service.removeSpace('op1', w.alpha)).toEqual({ ok: false, error: 'Tank does not have this space.' })
    await w.service.addSpace('op1', w.alpha)
    const removed = await w.service.removeSpace('op1', w.alpha)
    expect(removed.ok && removed.operator.spaces).toEqual([])
  })

  it('setAlwaysAllow sets the flag and emits operators:changed; an unlisted path says so', async () => {
    w = await makeWorld()
    expect(await w.service.setAlwaysAllow('op1', w.alpha, true)).toEqual({ ok: false, error: 'Tank does not have this space.' })
    await w.service.addSpace('op1', w.alpha)
    w.emitted.length = 0
    const on = await w.service.setAlwaysAllow('op1', w.alpha, true)
    expect(on.ok && on.operator.spaces?.[0]?.alwaysAllow).toBe(true)
    expect(w.emitted).toHaveLength(1)
    const off = await w.service.setAlwaysAllow('op1', w.alpha, false)
    expect(off.ok && off.operator.spaces?.[0]?.alwaysAllow).toBe(false)
  })
})

describe('remove and restore (B1.4, P11)', () => {
  it('remove pauses the schedules of the operator, leaves a schedule of no operator running, and restore resumes nothing', async () => {
    w = await makeWorld()
    w.schedules.insert(w.record({ id: 'mine1', operatorId: 'op1' }))
    w.schedules.insert(w.record({ id: 'mine2', operatorId: 'op1' }))
    w.schedules.insert(w.record({ id: 'gone', operatorId: 'op1', deletedAt: '2026-12-01T00:00:00.000Z' }))
    w.schedules.insert(w.record({ id: 'plain' }))
    expect((await w.service.remove('op1')).ok).toBe(true)
    expect(w.schedules.get('mine1')?.paused).toBe(true)
    expect(w.schedules.get('mine2')?.paused).toBe(true)
    expect(w.schedules.get('gone')?.paused).toBe(false)
    expect(w.schedules.get('plain')?.paused).toBe(false)
    expect((await w.service.restore('op1')).ok).toBe(true)
    expect(w.schedules.get('mine1')?.paused).toBe(true)
    expect(w.schedules.get('mine2')?.paused).toBe(true)
  })
})
