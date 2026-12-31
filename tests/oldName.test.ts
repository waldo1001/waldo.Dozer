import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Slice 190e (P3, decision 2139): after the rename, the old name `claunes` (any case) appears only where the app reads or guards an old
// thing on purpose. Every tracked file is searched (a file git does not track yet, like an untracked note in a checkout, is not), contents and names. A hit in a file that is
// not on this list fails the test. One entry is one path, or a folder when it ends in `/`, and says why. An entry that matches no hit fails too,
// so the list never keeps a reason that is gone. Slice 190f took `docs/user/` (except the one section that names the old app), CONTRIBUTING.md and
// the facts papers' wording of the app off it: what stays there is history or a former name on purpose.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const ALLOWED: ReadonlyArray<readonly [string, string]> = [
  // Papers: history keeps the old name (P3); the guide and the other papers speak Dozer (190f).
  ['DECISIONS.md', 'old decisions keep the old name (P3)'],
  ['docs/slices/', 'finished specs, STATUS and the slice template keep the old name (P3)'],
  ['docs/SDK-FACTS.md', 'dated observations, probe output, old version strings and the Dozer move evidence keep the old name (190f)'],
  ['docs/HANDOFF.md', 'a hand-off note of an earlier session keeps the old name (P3)'],
  ['docs/CODEX-ROADMAP.md', 'a roadmap of an earlier time keeps the old name (P3)'],
  ['docs/COPILOT-ROADMAP.md', 'a roadmap of an earlier time keeps the old name (P3)'],
  ['docs/COPILOT-TEST-SCRIPT.md', 'a manual test script of an earlier time keeps the old name (P3)'],
  ['docs/WINDOWS-ROADMAP.md', 'a roadmap of an earlier time keeps the old name (P3)'],
  ['docs/ci-runner.md', 'the self-hosted runner label and name are machine-side settings and keep their name; slice 191 reworks the runners'],
  ['docs/CODEX-FACTS.md', 'dated observations and probe output keep the old name (190f)'],
  ['docs/COPILOT-FACTS.md', 'dated observations keep the old name (190f)'],
  ['docs/user/getting-started.md', 'the section Coming from Claunes Agents names the former app and its folder on purpose (190f)'],
  ['CHANGELOG.md', 'the entries of the releases before 1.0.0 keep the old name (190f)'],
  ['TRADEMARK.md', 'names Claunes and Claunes Agents as former names of the marks (190f)'],
  ['docs/DEVELOPMENT.md', 'the development log (moved from README.md in slice 197) names the other app waldo.Claunes (same certificate) and the old things the rename reads on purpose'],
  ['CLAUDE.md', 'names the old folder, link and variables the rename guards on purpose'],
  // The data move and everything that reads or guards an old thing.
  ['src/main/platform/dataMove.ts', 'the move of ~/.claunes to ~/.dozer (190c)'],
  ['src/main/platform/legacyPath.ts', 'maps a path under the old data folder to the new one (190c)'],
  ['src/main/platform/startMove.ts', 'chooses the old and new folders of the move at start (190e)'],
  ['src/main/platform/homeGuard.ts', 'refuses the old variables and protects the old data folder (190e)'],
  ['src/main/profiles/env.ts', 'scrubs every old CLAUNES_ variable from a session (190e)'],
  ['src/main/profiles/store.ts', 'reads the stored old tool switch and old browser grants (190e)'],
  ['src/main/profiles/accountsApi.ts', 'passes the old and new data folder to delete (190e)'],
  ['src/main/profiles/delete.ts', 'deletes an account whose configDir still names the old folder (190c)'],
  ['src/main/archive/index/indexer.ts', 'stores a transcript folder under the new data folder while the old one is a link (190c)'],
  ['src/main/spaces/instance.ts', 'names both data folders while the old one is a link (190c)'],
  ['src/main/index.ts', 'the old-variable refusal and the start of the move (190e)'],
  ['src/main/handover/copilot.ts', 'strips a handover block written by the old app (190e)'],
  ['src/shared/oldNames.ts', 'the one place that names the old things the app still reads (190c)'],
  ['src/shared/sessionLinks.ts', 'reads old claunes:// links in old messages (190e)'],
  ['src/shared/nestedSessions.ts', 'reads the old first line of a nested session (190e)'],
  ['src/renderer/src/shell/oldKeys.ts', 'copies the old window layout keys (190c)'],
  ['src/main/db/migrations/001_initial.ts', 'the first migration defaults the origin to the old value of its time'],
  ['src/main/db/migrations/006_project_spaces.ts', 'an old migration names the old value of its time'],
  ['src/main/db/migrations/011_codex_session.ts', 'an old migration names the old value of its time'],
  ['src/main/db/migrations/012_copilot_session.ts', 'an old migration names the old value of its time'],
  ['src/main/db/migrations/014_space_removal.ts', 'an old migration names the old value of its time'],
  ['src/main/db/migrations/018_session_assistant.ts', 'an old migration names the old value of its time'],
  ['src/main/db/migrations/021_dozer.ts', 'turns the old origin value into the new one (190e)'],
  // The updater: the old bundle and the old zip are still handled until version 1.0.0 is installed (190b).
  ['src/main/updates/appNames.ts', 'the names of the versions before 1.0.0 (190b)'],
  ['src/main/updates/asset.ts', 'the old zip name before 1.0.0 (190b)'],
  ['src/main/updates/helper.ts', 'the old bundle the helper replaces (190b)'],
  ['src/main/updates/helperWindows.ts', 'the old program the Windows helper replaces (190b)'],
  ['src/main/updates/service.ts', 'the old bundle the service replaces (190b)'],
  ['src/main/updates/windowsAppFolder.ts', 'the old program name stays an allowed entry of the Windows folder (190b)'],
  // The GitHub watch, its CI runners and the guard scripts.
  ['scripts/github-watch.mjs', 'renames the old folder .claunes-watch (190e)'],
  ['scripts/lib/githubWatch.mjs', 'the old comment marker and the old watch folder (190e)'],
  ['.claude/skills/github-watch/posting.md', 'says the old comment marker still counts (190e)'],
  ['.gitignore', 'keeps the old watch folder out of git (190e)'],
  ['.github/workflows/agents-bump.yml', 'the self-hosted runner label and name are machine-side settings and keep their name; slice 191 reworks the runners'],
  ['.github/workflows/ci-x64.yml', 'the self-hosted runner label and name are machine-side settings and keep their name; slice 191 reworks the runners'],
  ['.github/workflows/ci.yml', 'the self-hosted runner label and name are machine-side settings and keep their name; slice 191 reworks the runners'],
  ['.github/workflows/release.yml', 'the self-hosted runner label and name are machine-side settings and keep their name; slice 191 reworks the runners'],
  ['.github/workflows/sign-check.yml', 'the self-hosted runner label and name are machine-side settings and keep their name; slice 191 reworks the runners'],
  ['scripts/deploy.sh', 'counts the old session variable as a session until waldo has switched to Dozer, M5 (decision 2197)'],
  ['.claude/skills/dozer-deploy/SKILL.md', 'names the old session variable until M5 (decision 2197)'],
  ['.claude/skills/dozer-release/SKILL.md', 'names the old session variable until M5 (decision 2197)'],
  ['.claude/skills/dev-loop/SKILL.md', 'names the old session variable until M5 (decision 2197)'],
  ['.claude/agents/dozer-coder.md', 'names the old app variable until M5 (decision 2197)'],
  ['tests/deployScript.test.ts', 'tests that the old session variable counts as a session (decision 2197)'],
  ['scripts/smoke.sh', 'refuses a home that overlaps the old data folder'],
  ['scripts/slice-queue.mjs', 'the registry folder claunes-slice-numbers keeps its name'],
  ['scripts/probe-dozer-move.ts', 'the probe of the move (190a) names the folders it moves'],
  // Tests of all of the above.
  ['tests/oldName.test.ts', 'this test names the old name'],
  ['tests/oldNames.test.ts', 'tests the old names (190c)'],
  ['tests/oldNamesRead.test.ts', 'tests that old data is still read (190e)'],
  ['tests/oldKeys.test.ts', 'tests the old window keys (190c)'],
  ['tests/dataMove.test.ts', 'tests the move (190c)'],
  ['tests/legacyPath.test.ts', 'tests the old path mapping (190c)'],
  ['tests/startMove.test.ts', 'tests the start of the move (190e)'],
  ['tests/moveNotice.test.ts', 'tests the notice that names the old app (190e)'],
  ['tests/homeGuard.test.ts', 'tests the refusal of the old variables (190e)'],
  ['tests/homeGuardFirmlink.test.ts', 'tests the guard on the old data folder through firmlink spellings (220a)'],
  ['tests/env.test.ts', 'tests that a session has no old variable (190e)'],
  ['tests/db.test.ts', 'tests migration 021 (190e)'],
  ['tests/githubWatch.test.ts', 'tests the old marker and watch folder (190e)'],
  ['tests/githubWatchStub.test.ts', 'the registry folder claunes-slice-numbers keeps its name'],
  ['tests/smokeRestart.test.ts', 'tests the guard on the old data folder'],
  ['tests/agentsBumpWorkflow.test.ts', 'the runner label stays (see .github/workflows/)'],
  ['tests/ciWorkflow.test.ts', 'the runner labels stay (see .github/workflows/)'],
  ['tests/releaseIntelSign.test.ts', 'the runner label stays (see .github/workflows/)'],
  ['tests/fakes/fakeAppBundle.ts', 'a fake of the old app bundle for the bridge tests (190b)'],
  ['tests/updatesAppNames.test.ts', 'tests the old names of the versions before 1.0.0 (190b)'],
  ['tests/updatesAsset.test.ts', 'tests the old zip name (190b)'],
  ['tests/updatesAssetWindows.test.ts', 'tests the old Windows zip name (190b)'],
  ['tests/updatesCopyFolder.test.ts', 'tests the old Windows folder (190b)'],
  ['tests/updatesHelper.test.ts', 'tests the helper that replaces the old bundle (190b)'],
  ['tests/updatesHelperFixes.test.ts', 'tests the helper that replaces the old bundle (190b)'],
  ['tests/updatesHelperSwap.test.ts', 'tests the helper that replaces the old bundle (190b)'],
  ['tests/updatesHelpers.ts', 'helpers of the updater tests name the old bundle (190b)'],
  ['tests/updatesInstallFailed.test.ts', 'tests the old bundle after a failed install (190b)'],
  ['tests/updatesIpc.test.ts', 'tests the updater with the old bundle (190b)'],
  ['tests/updatesService.test.ts', 'tests the updater with the old bundle (190b)'],
  ['tests/updatesStartInstall.test.ts', 'tests the updater with the old bundle (190b)'],
  ['tests/updatesVerify.test.ts', 'tests the check of the old bundle (190b)'],
  ['tests/updatesVerifyWindows.test.ts', 'tests the check of the old Windows program (190b)'],
  ['tests/updatesVersion.test.ts', 'tests the updater with the old bundle (190b)'],
  ['tests/updatesVersionWindows.test.ts', 'tests the updater with the old Windows program (190b)'],
  ['tests/updatesWindowsElevate.real.test.ts', 'tests the Windows helper with the old program (190b)'],
  ['tests/updatesWindowsFolder.test.ts', 'tests the old program name as an allowed entry (190b)'],
  ['tests/updatesWindowsHelper.real.test.ts', 'tests the Windows helper with the old program (190b)'],
  ['tests/updatesWindowsHelper.test.ts', 'tests the Windows helper with the old program (190b)'],
  ['tests/updatesWindowsStage.test.ts', 'tests the Windows stage of the old program (190b)']
]

const NAME = /claunes/i

function listed(): string[] {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return out.split('\0').filter((path) => path !== '' && existsSync(join(ROOT, path)))
}

function contentHit(path: string): boolean {
  const buffer = readFileSync(join(ROOT, path))
  if (buffer.subarray(0, 8000).includes(0)) return false // a picture or another binary: not text
  return NAME.test(buffer.toString('utf8'))
}

const covers = (entry: string, path: string): boolean => (entry.endsWith('/') ? path.startsWith(entry) : path === entry)

describe('the old name (slice 190e)', () => {
  const files = listed()
  const hits = files.filter((path) => NAME.test(path) || contentHit(path))

  it('every hit is on the allow list', () => {
    const stray = hits.filter((path) => !ALLOWED.some(([entry]) => covers(entry, path)))
    expect(stray).toEqual([])
  })

  it('every entry of the allow list still matches a hit, and says why', () => {
    const unused = ALLOWED.filter(([entry]) => !hits.some((path) => covers(entry, path))).map(([entry]) => entry)
    expect(unused).toEqual([])
    for (const [, why] of ALLOWED) expect(why.length).toBeGreaterThan(10)
  })

  it('no path is on the list twice', () => {
    const paths = ALLOWED.map(([entry]) => entry)
    expect(new Set(paths).size).toBe(paths.length)
  })
})

// Slice 190f (P15, P17, P9): the guide tells a user of the old app what came along and what to do by hand.
describe('the guide for people coming from the old app (slice 190f)', () => {
  const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8')

  it('getting-started.md has the section with the link, the website logins, the Dock, the Windows shortcut and the old app data folder', () => {
    const text = read('docs/user/getting-started.md')
    const start = text.indexOf('### Coming from Claunes Agents')
    expect(start).toBeGreaterThan(-1)
    expect(text.slice(0, start)).not.toMatch(NAME) // the rest of the page, which is allowed as a whole file, says Dozer only
    const section = text.slice(start)
    expect(section).toContain('~/.dozer')
    expect(section).toContain('~/.claunes') // the link that must stay
    expect(section).toMatch(/Sign in to those sites again/)
    expect(section).toMatch(/Dock/)
    expect(section).toContain('Dozer.exe') // the Windows shortcut of the old program breaks (P15)
    expect(section).toContain('waldo-claunes-agents') // the old app data folder (P17)
    expect(section).toMatch(/Trash/)
  })

  it('updates.md names the Windows program Dozer.exe and no old name', () => {
    const text = read('docs/user/updates.md')
    expect(text).toContain('Dozer.exe')
    expect(text).not.toMatch(NAME)
  })

  it('the changelog title says Dozer and Unreleased has the three lines of the rename', () => {
    const text = read('CHANGELOG.md')
    expect(text.split('\n')[0]).toBe('# What is new in Dozer')
    const unreleased = text.slice(text.indexOf('## Unreleased'), text.indexOf('## 0.'))
    expect(unreleased).toContain('Claunes Agents is now Dozer, with a new logo.')
    expect(unreleased).toContain('A link named ~/.claunes stays; do not remove it')
    expect(unreleased).toContain('add Dozer to your Dock')
  })
})
