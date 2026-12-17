import { describe, expect, it } from 'vitest'
import { TitleService } from '../src/main/overview/titles'
import type { LocalEndpoint } from '../src/shared/contracts'
import { createFakeSdk } from './fakes/fakeSdk'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

// Slice 186b, B7.3 (P14): no generated title on a local account; the first-message title stays.
const LOCAL: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 }

function service(account = makeAccount({ provider: 'local', local: LOCAL })) {
  const { client, runs } = createFakeSdk()
  const applied: Array<[string, string]> = []
  const titles = new TitleService({
    sdk: () => client,
    getProfile: () => makeProfile(),
    getAccount: () => account,
    claudePath: '/opt/claude',
    loginShellPath: async () => undefined,
    apply: (id, title) => {
      applied.push([id, title])
    }
  })
  return { titles, runs, applied }
}

describe('titles on a local account', () => {
  it("a local session's first reply makes no title query", async () => {
    const { titles, runs, applied } = service()
    titles.onTurnFinished({ summary: summary({ titleSource: 'first_message', turns: 1 }), firstMessage: 'Fix it', firstReply: 'Fixed' })
    await new Promise((r) => setTimeout(r, 20))
    expect(runs).toHaveLength(0)
    expect(applied).toEqual([])
  })

  it('a Claude session still asks (unchanged)', async () => {
    const { titles, runs } = service(makeAccount())
    titles.onTurnFinished({ summary: summary({ titleSource: 'first_message', turns: 1 }), firstMessage: 'Fix it', firstReply: 'Fixed' })
    await new Promise((r) => setTimeout(r, 20))
    expect(runs).toHaveLength(1)
  })
})
