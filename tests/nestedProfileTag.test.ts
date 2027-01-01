import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { answeredLabel } from '../src/renderer/src/chat/PermissionCard'
import { codexAnsweredLabel } from '../src/renderer/src/chat/codex/codexCardView'
import { copilotAnsweredLabel } from '../src/renderer/src/chat/copilot/copilotCardView'
import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import { otherProfileOf } from '../src/renderer/src/nested/otherProfile'
import { ScheduledSectionView } from '../src/renderer/src/schedules/ScheduledSection'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import type { SessionSummary } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './authFakes'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

// Slice 262c (B7, B8).
const profiles = [makeProfile({ id: 'p1', name: 'Test-A', accountId: 'a1' }), makeProfile({ id: 'p2', name: 'Test-B', accountId: 'b1' }), makeProfile({ id: 'p3', name: 'Test-A2', accountId: 'a1' })]
const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' }), makeAccount({ id: 'b1', label: 'Test-Beta' })]
const parent = summary({ id: 'P', title: 'Parent one', profileId: 'p1', accountId: 'a1' })
const other = summary({ id: 'C', title: 'Child other', parentSessionId: 'P', profileId: 'p2', accountId: 'b1' })
const sameAccount = summary({ id: 'D', title: 'Child same', parentSessionId: 'P', profileId: 'p3', accountId: 'a1' })
const tagOf = (all: SessionSummary[]) => (s: SessionSummary) => otherProfileOf(s, all, profiles, accounts)
const TAG = '<span class="sp-profile" title="Runs on the profile Test-B (Test-Beta)">Test-B</span>'

describe('otherProfileOf (B8.1)', () => {
  it('T25 names the profile and account of a child on another account', () => {
    expect(otherProfileOf(other, [parent, other], profiles, accounts)).toEqual({ name: 'Test-B', title: 'Runs on the profile Test-B (Test-Beta)' })
  })

  it('T25 null for the same account, no parent, a missing parent, an unknown profile or account', () => {
    expect(otherProfileOf(sameAccount, [parent, sameAccount], profiles, accounts)).toBeNull()
    expect(otherProfileOf(parent, [parent], profiles, accounts)).toBeNull()
    expect(otherProfileOf(other, [other], profiles, accounts)).toBeNull()
    expect(otherProfileOf({ ...other, profileId: 'zz' }, [parent, other], profiles, accounts)).toBeNull()
    expect(otherProfileOf({ ...other, accountId: 'zz' }, [parent, other], profiles, accounts)).toBeNull()
  })
})

describe('the profile tag on a child row (B8.2)', () => {
  const rows = (active: SessionSummary[]): string =>
    renderToStaticMarkup(createElement(NestedRows, { active, activeId: null, onSelectSession: () => undefined, onSelectHistory: () => undefined, onContextMenu: () => undefined, profileTag: tagOf(active) }))

  it('T25 NestedRows renders it after the title, only on the child on another account', () => {
    const html = rows([parent, other, sameAccount])
    expect(html).toContain(`Child other</span>${TAG}`)
    expect(html.match(/sp-profile/g)).toHaveLength(1)
    expect(rows([parent, sameAccount])).not.toContain('sp-profile')
  })

  it('T25 ScheduledSectionView renders it only on that child row', () => {
    const run = summary({ id: 'P', scheduleId: 'a', title: 'Sweep run', profileId: 'p1', accountId: 'a1', startedAt: '2026-12-14T08:00:00.000Z' })
    const view = (runs: SessionSummary[]): string =>
      renderToStaticMarkup(
        createElement(ScheduledSectionView, {
          entries: scheduledOf([schedule({ id: 'a' })], runs),
          activeId: null,
          activeScheduleId: null,
          onOpenSchedule: () => undefined,
          onSelectRun: () => undefined,
          profileTag: tagOf(runs)
        })
      )
    const html = view([run, other, sameAccount])
    expect(html).toContain(`Child other</span>${TAG}`)
    expect(html.match(/sp-profile/g)).toHaveLength(1)
    expect(view([run, sameAccount])).not.toContain('sp-profile')
  })
})

describe('the resolved line (B7)', () => {
  it('T26 all three label functions say the other account allowed it', () => {
    const text = "Allowed by the other account's setting"
    const request = { autoAllowed: 'otherAccount' as const }
    expect(answeredLabel({ kind: 'allow_once' }, request)).toBe(text)
    expect(codexAnsweredLabel({ kind: 'allow_once' }, request)).toBe(text)
    expect(copilotAnsweredLabel({ kind: 'allow_once' }, request)).toBe(text)
  })
})
