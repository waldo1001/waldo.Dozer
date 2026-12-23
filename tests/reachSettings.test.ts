import { afterEach, describe, expect, it } from 'vitest'
import { OPERATOR_SERVER, OPERATOR_TOOLS } from '../src/shared/operatorReach'
import { reachHandlersOf, reachServer } from '../src/main/operators/reach/server'
import { CALLER, makeWorld, type World } from './reachHelpers'

// Slice 212a (B2.4): the settings tools of an operator.

let w: World
afterEach(() => w?.close())

describe('rename_operator', () => {
  it('renames without a card; a taken name returns the text of 210', async () => {
    w = await makeWorld()
    expect(await w.actions.renameOperator(CALLER, { name: 'Pilot' })).toEqual({ text: 'You are now called Pilot.', isError: false })
    expect(w.current().name).toBe('Pilot')
    expect(w.asked).toHaveLength(0)
    expect(await w.actions.renameOperator(CALLER, { name: 'dozer' })).toEqual({ text: 'Another operator is already called dozer.', isError: true })
    expect(w.current().name).toBe('Pilot')
  })
})

describe('set_instructions', () => {
  it('raises a card; Deny keeps the old text; Allow stores the new one', async () => {
    w = await makeWorld()
    w.store.patch('op1', { instructions: 'old text' })
    w.answers.push({ behavior: 'deny', message: 'no' })
    expect(await w.actions.setInstructions(CALLER, { text: 'new text' })).toEqual({ text: 'The user did not allow this change. Note: no', isError: true })
    expect(w.current().instructions).toBe('old text')
    expect(w.asked[0]).toMatchObject({ toolName: 'mcp__dozer-operator__set_instructions', input: { instructions: 'new text' } })
    expect(w.asked[0]!.decisionReason).toBe('Replaces the instructions of Tank (8 characters) with a text of 8 characters. New conversations use them.')
    const out = await w.actions.setInstructions(CALLER, { text: 'new text' })
    expect(out).toEqual({ text: 'Instructions saved. New conversations use them.', isError: false })
    expect(w.current().instructions).toBe('new text')
  })

  it('a text that is too long is refused before the card', async () => {
    w = await makeWorld()
    const out = await w.actions.setInstructions(CALLER, { text: 'x'.repeat(20_001) })
    expect(out).toEqual({ text: 'Instructions can be 20,000 characters at most.', isError: true })
    expect(w.asked).toHaveLength(0)
  })
})

describe('add_space, remove_space and set_always_allow', () => {
  it('add_space raises a card and adds only on Allow', async () => {
    w = await makeWorld()
    w.answers.push({ behavior: 'deny' })
    expect(await w.actions.addSpace(CALLER, { space: w.alpha })).toEqual({ text: 'The user did not allow this space.', isError: true })
    expect(w.current().spaces ?? []).toEqual([])
    expect(w.asked[0]).toMatchObject({ toolName: 'mcp__dozer-operator__add_space', input: { space: w.alpha } })
    expect(w.asked[0]!.decisionReason).toBe(`Adds the space alpha (${w.alpha}) to Tank. Tank can then ask to start sessions and make schedules there.`)
    expect(await w.actions.addSpace(CALLER, { space: w.alpha })).toEqual({ text: 'Added alpha. Starting a session there still asks the user each time.', isError: false })
    expect(w.current().spaces?.map((s) => s.path)).toEqual([w.alpha])
  })

  it('add_space refuses a folder that is no space and a duplicate before the card', async () => {
    w = await makeWorld()
    expect(await w.actions.addSpace(CALLER, { space: '/nowhere' })).toEqual({ text: 'That folder is not one of your spaces.', isError: true })
    await w.service.addSpace('op1', w.alpha)
    expect(await w.actions.addSpace(CALLER, { space: w.alpha })).toEqual({ text: 'Tank already has this space.', isError: true })
    expect(w.asked).toHaveLength(0)
  })

  it('remove_space and set_always_allow off raise no card; on raises one', async () => {
    w = await makeWorld()
    await w.service.addSpace('op1', w.alpha)
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    expect(await w.actions.setAlwaysAllow(CALLER, { space: w.alpha, on: false })).toEqual({ text: 'Sessions in alpha ask the user again.', isError: false })
    expect(w.asked).toHaveLength(0)
    expect(w.current().spaces?.[0]?.alwaysAllow).toBe(false)
    expect(await w.actions.setAlwaysAllow(CALLER, { space: w.alpha, on: true })).toEqual({ text: 'Sessions in alpha start without asking.', isError: false })
    expect(w.asked).toHaveLength(1)
    expect(w.asked[0]!.decisionReason).toBe(`Lets Tank start sessions in alpha (${w.alpha}) without asking, until you switch it off on the operator's screen.`)
    expect(w.current().spaces?.[0]?.alwaysAllow).toBe(true)
    expect(await w.actions.removeSpace(CALLER, { space: w.alpha })).toEqual({ text: 'Removed alpha from your spaces.', isError: false })
    expect(w.asked).toHaveLength(1)
    expect(w.current().spaces).toEqual([])
  })
})

describe('get_operator and list_my_spaces', () => {
  it('get_operator answers the six lines', async () => {
    w = await makeWorld()
    w.store.patch('op1', { instructions: 'abcde' })
    await w.service.addSpace('op1', w.alpha)
    w.schedules.insert(w.record({ operatorId: 'op1' }))
    w.openStarted.n = 2
    const out = await w.actions.getOperator(CALLER)
    expect(out.text.split('\n')).toEqual(['Name: Tank', 'Profile: Test-Home-Profile (Test-Home)', 'Instructions: 5 characters', 'Spaces: 1', 'Schedules: 1 of 20', 'Open sessions you started: 2 of 5'])
  })

  it('list_my_spaces lists the spaces with their profile and state, or says there are none', async () => {
    w = await makeWorld()
    expect((await w.actions.listMySpaces(CALLER)).text).toBe('You have no spaces. You work only in your own folder. add_space asks the user for one.')
    await w.service.addSpace('op1', w.alpha)
    await w.service.addSpace('op1', w.beta)
    await w.service.setAlwaysAllow('op1', w.beta, true)
    expect((await w.actions.listMySpaces(CALLER)).text).toBe(`1. alpha | ${w.alpha} | profile: Test-Alpha-Profile (Test-Other) | asks each time\n2. beta | ${w.beta} | profile: Test-Beta-Profile (Test-Home) | always allowed`)
  })

  it('every tool says This operator was removed. when the operator is gone', async () => {
    w = await makeWorld()
    await w.service.remove('op1')
    expect(await w.actions.getOperator(CALLER)).toEqual({ text: 'This operator was removed.', isError: true })
    expect(await w.actions.renameOperator(CALLER, { name: 'X' })).toEqual({ text: 'This operator was removed.', isError: true })
  })
})

describe('the server', () => {
  it('is built per session with eleven tools and handlers the fake SDK can reach', async () => {
    w = await makeWorld()
    const config = reachServer(w.actions, CALLER)
    expect(config.name).toBe(OPERATOR_SERVER)
    const handlers = reachHandlersOf(config)!
    expect(Object.keys(handlers)).toHaveLength(OPERATOR_TOOLS.length)
    const out = await handlers.rename_operator({ name: 'Pilot' })
    expect(out.text).toBe('You are now called Pilot.')
  })
})
