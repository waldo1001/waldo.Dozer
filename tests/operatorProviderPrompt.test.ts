import { utimesSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'
import { memoryAppend } from '../src/main/operators/memory/prompt'
import { operatorTextFor } from '../src/main/operators/providers/prompt'
import { NOTES_CAP, NOTES_CAP_SMALL } from '../src/shared/operatorMemory'
import { reachAppend, spacesOf } from '../src/shared/operatorReach'
import { operatorAppend } from '../src/shared/operators'
import { NOW } from './reachHelpers'
import { makeProviderWorld, type ProviderWorld } from './operatorProviderWorld'

// Slice 214a (B2.1, B2.3, P2, P4): the text of an operator's conversation on Codex and Copilot, and the smaller notes cap.

let pw: ProviderWorld
afterEach(() => pw?.w.close())

describe('operatorTextFor (B2.1)', () => {
  it('is operatorAppend, a blank line, memoryAppend and a blank line and reachAppend of the spaces', async () => {
    pw = await makeProviderWorld()
    const { w, deps, memoryDir } = pw
    await w.service.addSpace('op1', w.alpha)
    const store = createMemoryStore(memoryDir, () => NOW)
    store.saveNote({ title: 'Habits', text: 'Likes tea.' })
    const op = w.store.get('op1')!
    const expected = `${operatorAppend(op)}\n\n${memoryAppend(store.snapshot(NOTES_CAP_SMALL))}\n\n${reachAppend(spacesOf(op))}`
    expect(operatorTextFor(deps, w.work, 'codex')).toBe(expected)
    expect(operatorTextFor(deps, w.work, 'copilot')).toBe(expected)
    expect(expected).toContain('### Habits (habits.md)')
    expect(expected.endsWith(`- alpha (${w.alpha})`)).toBe(true)
  })

  it('without keepMemory leaves the memory block out', async () => {
    pw = await makeProviderWorld({ keepMemory: false })
    const { w, deps } = pw
    const op = w.store.get('op1')!
    expect(operatorTextFor(deps, w.work, 'codex')).toBe(`${operatorAppend(op)}\n\n${reachAppend(spacesOf(op))}`)
  })

  it('is undefined for a folder that belongs to no operator', async () => {
    pw = await makeProviderWorld()
    expect(operatorTextFor(pw.deps, pw.w.alpha, 'codex')).toBeUndefined()
  })
})

describe('the notes cap on these providers (B2.3, P4)', () => {
  it('notes of 30,000 characters in two notes load only the newest', async () => {
    pw = await makeProviderWorld()
    const { w, deps, memoryDir } = pw
    const store = createMemoryStore(memoryDir, () => NOW)
    store.saveNote({ title: 'Older', text: 'o'.repeat(15_000) })
    store.saveNote({ title: 'Newer', text: 'n'.repeat(15_000) })
    // Order by the time of the file, as the store does.
    utimesSync(join(memoryDir, 'notes', 'older.md'), new Date(2026, 11, 1), new Date(2026, 11, 1))
    utimesSync(join(memoryDir, 'notes', 'newer.md'), new Date(2026, 11, 2), new Date(2026, 11, 2))
    const text = operatorTextFor(deps, w.work, 'codex')!
    expect(text).toContain('### Newer (newer.md)')
    expect(text).not.toContain('### Older (older.md)')
    expect(text).toContain('## Notes not loaded (read them with read_note)\n- Older (older.md)')
    // Claude keeps 40,000: both fit.
    expect(store.snapshot().notes.every((n) => n.loaded)).toBe(true)
    expect(store.snapshot(NOTES_CAP_SMALL).notes.filter((n) => n.loaded).map((n) => n.title)).toEqual(['Newer'])
  })

  it('the Memory tab reports the cap of the operator profile', async () => {
    pw = await makeProviderWorld()
    const { w } = pw
    const cap = async (): Promise<number> => {
      const result = await w.service.memory('op1')
      if (!result.ok) throw new Error('error' in result ? result.error : 'changed')
      return result.memory.cap
    }
    expect(await cap()).toBe(NOTES_CAP)
    await pw.moveTo('px')
    expect(await cap()).toBe(NOTES_CAP_SMALL)
    await pw.moveTo('pk')
    expect(await cap()).toBe(NOTES_CAP_SMALL)
    await pw.moveTo('p1')
    expect(await cap()).toBe(NOTES_CAP)
  })
})
