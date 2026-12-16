import { describe, expect, it } from 'vitest'
import { createHarness, flush } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

/** Slice 184b: SDK 0.3.349 keeps fewer prompt suggestions after 8 unattended turns unless CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true (decision 2075, P4). */

const ENV = 'CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION'
type Extra = NonNullable<Parameters<typeof createHarness>[2]>

async function started(extra: Extra) {
  const h = createHarness(undefined, undefined, extra)
  await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })
  return h.runs[h.runs.length - 1]!
}

describe('prompt suggestions on SDK 0.3.349 (slice 184b, rule 7)', () => {
  it('T1 a project session with suggestions on gets the option and the env var', async () => {
    const run = await started({ promptSuggestions: () => true })
    expect(run.options.promptSuggestions).toBe(true)
    expect(run.options.env?.[ENV]).toBe('true')
    // the account's config dir stays in the same env (the var is added, not a replacement)
    expect(run.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
  })

  it('T2 a scheduled run gets neither the option nor the env var', async () => {
    const h = createHarness(undefined, undefined, { promptSuggestions: () => true })
    h.repository.upsert(summary({ id: 'run1', accountId: 'a1', status: 'idle', scheduleId: 'sch1' }))
    await h.manager.send('run1', 'check it')
    await flush()
    expect(h.runs).toHaveLength(1)
    expect('promptSuggestions' in h.runs[0]!.options).toBe(false)
    expect(h.runs[0]!.options.env?.[ENV]).toBeUndefined()
  })

  it('T3 suggestions off in settings: neither the option nor the env var', async () => {
    const run = await started({ promptSuggestions: () => false })
    expect('promptSuggestions' in run.options).toBe(false)
    expect(run.options.env?.[ENV]).toBeUndefined()
    const none = await started({})
    expect('promptSuggestions' in none.options).toBe(false)
    expect(none.options.env?.[ENV]).toBeUndefined()
  })
})
