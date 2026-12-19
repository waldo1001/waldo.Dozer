---
slice: 196
title: Go-public scan
owns.196: scripts/public-check.mjs, scripts/lib/publicCheck.mjs, scripts/lib/publicCheck.d.mts, tests/publicCheck.test.ts, tests/publicCheckCli.test.ts, tests/fakes/fakeGhPublic.mjs
---

# Slice 196: Go-public scan

`queued`, released by waldo 2026-12-19 (P<n> = decision 2201+n). Depends on: nothing. May run beside 197 and 198 (disjoint files). Decisions: 4, 38, 2126, 2159; 2202-2211 (P1-P10 below). Owns: see the frontmatter.

This is one of three slices that prepare the repo for going public (decision 2159): 196 the scan, 197 the public README, 198 the user guide checked against the code. Slice 191 (hosted runners) comes on top, about a week before the day.

## Goal

waldo can run one read-only command that lists every place where a secret or a private detail sits in what becomes public with the repo: the current files, every commit on GitHub (diffs, messages, author addresses), pull requests, issues, their comments, release notes and the logs of every CI run. The report lets him decide per finding what to do; the script changes nothing.

Out of scope: fixing, rewriting or deleting anything (P1: decided after the report); the README (197); the guide (198); the runners (191); making the repo public.

## Go-live checklist (all must hold before the repo is made public)

Recorded here so it is in one place; none of these is code of this slice.

1. Anthropic has answered waldo's question about decision 38 (claude.ai login in a public app) and waldo has recorded the answer as a decision. Decision 38 stays in force until then.
2. iFacto has agreed that its name and logo (`src/renderer/src/theme/ifacto/`) are published (P9).
3. Slices 196, 197 and 198 are done, the scan has run on the real repo (P10) and every finding has waldo's decision carried out.
4. Slice 191 is unblocked about a week before and has landed (CLAUDE.local.md reminder, decision 2158).

## Verified against the code (2026-12-19, commit ecd70c6)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Decision 38: "Going public needs approval first", not superseded | `DECISIONS.md:71`; `grep -n "Supersedes.* 38" DECISIONS.md` finds nothing | Go-live item 1 |
| Decision 2159: the secrets check is a separate slice, needed before go-live | `DECISIONS.md:2803` | This slice |
| 1674 commits on all refs, 1386 on main; 132 PRs; 1 issue; 1749 workflow runs | `git rev-list --all --count`; `gh pr list -s all -L 1000 --json number \| jq length`; `gh issue list ...`; `gh api repos/waldo1001/waldo.Dozer/actions/runs --jq .total_count` | Scale: the CI logs dominate the run time |
| `gitleaks` and `trufflehog` are not installed; every dependency is pinned | `which gitleaks trufflehog`; CLAUDE.md | Own script, no new dependency (P4) |
| A fake `gh` for tests exists but belongs to slice 86b | `tests/fakes/fakeGh.mjs:1-8` | This slice adds its own `tests/fakes/fakeGhPublic.mjs` |
| Token-like strings in the tree today are examples in prose (`ghp_[redacted]`, `ghp_`) | `git grep -n "ghp_" README.md docs/COPILOT-FACTS.md` (README.md:309, COPILOT-FACTS.md:228) | The report must show them so waldo can dismiss them; no allow list for them in code |
| `/Users/waldo` appears in 7 tracked files; iFacto/Dynex names in DECISIONS, README, SDK-FACTS and many specs | `git grep -c "/Users/waldo" \| wc -l`; `git grep -liE "ifacto\|dynex"` | Built-in `home-path` pattern; names come from the term file |
| Scripts with shared logic keep it in `scripts/lib/*.mjs` with a `.d.mts` beside it, tested by Vitest | `scripts/lib/sliceQueue.mjs`, `scripts/lib/sliceQueue.d.mts` | Same layout here |
| `gh run view <id> --log` prints a finished run's log as text; GitHub keeps logs for a limited time (repo setting, default 90 days), after which the run stays without a log | `gh help run view`; GitHub docs "Workflow run logs" | A run without a log is counted as `log gone`, not an error |

## Behaviour

1. **Command.** `node scripts/public-check.mjs --out <file> [--terms <file>] [--repo <owner/name>] [--skip-ci-logs]`. Default `--repo waldo1001/waldo.Dozer`. Run from the repo root. `scripts/public-check.mjs` only parses arguments and calls `runPublicCheck(opts)` in `scripts/lib/publicCheck.mjs`.
2. **Read-only (P5).** The script runs only `git` read commands (`for-each-ref`, `rev-list`, `log`, `ls-files`, `grep`, `show`) and `gh` reads (`gh api <path>` without `-X`/`--method`/`-f`/`-F`, `gh run view <id> --log`). It never runs `git fetch`, never writes in the repo and never deletes anything. The `gh` binary is `process.env.DOZER_PUBLIC_CHECK_GH` when set (tests), else `gh` on PATH.
3. **The report file (P6).** `--out` is required. A path inside the repo (after `realpath` of its folder) is refused: exit 4, stderr `public-check: --out must be outside the repository`. An existing file is overwritten. The term file path is never written into the report.
4. **What is read (P7: everything on GitHub).**
   - **Files:** every tracked file of `HEAD` (`git ls-files`), text only (a file with a NUL byte in its first 8000 bytes is skipped).
   - **History:** every commit reachable from `refs/remotes/origin/*` and `refs/tags/*` (`git rev-list --remotes=origin --tags`), each once: its message, its added lines (`git log -p --no-color --format=...`, lines starting with `+`, not `+++`), and its author and committer e-mail.
   - **GitHub text:** `repos/<repo>/issues?state=all` (title, body; includes PRs), `repos/<repo>/issues/comments`, `repos/<repo>/pulls/comments`, `repos/<repo>/pulls/<n>/reviews` (body) for every PR number, `repos/<repo>/releases` (name, body), all with `--paginate` and `per_page=100`.
   - **CI logs:** every run of `repos/<repo>/actions/runs` (paginated); for each `gh run view <id> -R <repo> --log`. Exit non-zero with stderr containing `log not found` or HTTP 404/410: counted as `log gone`. Any other gh failure on one run: listed under `Runs not read` with the first line of stderr, and the scan goes on. `--skip-ci-logs` skips this part (for a quick first pass). At most 4 runs are read at once.
   - Before anything else: `gh auth status` fails, or `gh` is missing: exit 3, stderr `public-check: gh is not installed or not logged in`.
5. **Built-in patterns** (`BUILT_IN_PATTERNS` in `publicCheck.mjs`, name and RegExp, all global):
   | name | pattern |
   |---|---|
   | `anthropic-key` | `sk-ant-[A-Za-z0-9_-]{20,}` |
   | `openai-key` | `sk-(?!ant-)[A-Za-z0-9_-]{32,}` |
   | `github-token` | `(?:ghp\|gho\|ghu\|ghs\|ghr)_[A-Za-z0-9]{36}\|github_pat_[A-Za-z0-9_]{22,}` |
   | `aws-key` | `AKIA[0-9A-Z]{16}` |
   | `private-key` | `-----BEGIN [A-Z ]*PRIVATE KEY-----` |
   | `bearer` | `Bearer [A-Za-z0-9._~+/-]{20,}=*` |
   | `email` | `[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}` except addresses ending in `@users.noreply.github.com`, `@anthropic.com`, `@example.com`, `@example.org`, `@example.net`, `@test`, `.invalid` |
   | `home-path` | `/Users/(?!runner/\|Shared/)[A-Za-z0-9._-]+` and `[A-Za-z]:\\\\Users\\\\(?!runneradmin\\\\)[A-Za-z0-9._-]+` |
   | `private-ip` | `\b(?:10\.\d{1,3}\|192\.168\|172\.(?:1[6-9]\|2\d\|3[01]))\.\d{1,3}\.\d{1,3}\b` |
6. **Term file (P2).** `--terms <file>`: one term per line, trimmed; empty lines and lines starting with `#` are skipped. A term matches case-insensitively as a literal (regex characters escaped). Term number N is its position among the kept lines, counting from 1. A missing or unreadable file: exit 2, stderr `public-check: cannot read the term file`. The report names a term only as `term #N`, never its text.
7. **Masking.** Every match is shown as its first 3 characters followed by `***` (`iFacto` -> `iFa***`, `ab` -> `ab***`). No line of context is printed.
8. **Grouping.** A finding's key is `(pattern or term #N, masked match)`. Files: one line per location `path:line`. History: one line per key with the count of commits, the first and the last commit (short hash and date) in which it was added. GitHub text: one line per location with its `html_url`. CI logs: one line per run (run id, workflow name, created date, keys found with counts). Commit authors: the distinct author and committer addresses, masked, with commit counts, under their own heading (these are always listed, matched or not).
9. **Report layout** (Markdown, sections in this order, each with a count in its heading): `# Public check <repo> <ISO date>`, `## Summary` (one line per section: count of findings), `## Files`, `## History`, `## Commit authors`, `## GitHub text`, `## CI logs`, `## Runs to delete`, `## Runs not read`, `## Log gone` (count only). Sort: Files by path then line; History by count descending then key; GitHub text by URL; CI logs by run id ascending.
10. **Runs to delete (P5).** One line per run that had a finding: `gh run delete <id> -R <repo>`, in a fenced `sh` block. The script prints them; it never runs them.
11. **Exit codes.** 0 no finding in any section (Commit authors does not count), 1 at least one finding, 2 usage error (unknown flag, missing `--out`: stderr starts `public-check: usage:`), 3 gh missing or not logged in, 4 `--out` inside the repo. Progress goes to stderr as `public-check: <section> <done>/<total>`, at most once per second.

## Interfaces

```ts
// scripts/lib/publicCheck.d.mts
export interface Pattern { name: string; re: RegExp }
export const BUILT_IN_PATTERNS: readonly Pattern[]
export function loadTerms(text: string): string[]                       // rule 6
export function mask(match: string): string                             // rule 7
export function findInText(text: string, patterns: readonly Pattern[], terms: readonly string[]): { key: string; masked: string; line: number }[]
// key is the pattern name or `term #N`; line counts from 1
export interface PublicCheckOptions { out: string; terms?: string; repo: string; skipCiLogs: boolean; repoRoot: string; gh: string }
export function runPublicCheck(opts: PublicCheckOptions): Promise<number>   // the exit code of rule 11
```

## Decisions

Follows 4 (private until decided), 38 (stays in force; go-live item 1), 2126 and 2159.

- P1. What happens to private details in the git history: decided by waldo after the scan report, per finding (keep, fix the tree only, rewrite with git-filter-repo, or a fresh public repo). Real secrets are rotated in every case. (waldo, 2026-12-19)
- P2. Private words come from a term file outside the repo, passed as `--terms`; the report shows only `term #N`. Built-in patterns cover tokens, keys, addresses, home paths and private IPs. (waldo)
- P3. CI logs: the scan reads every run's log and lists the runs with a finding; only the runs waldo approves are deleted. (waldo)
- P4. Own Node script with fixture tests; no gitleaks or trufflehog. (waldo)
- P5. The script is read-only: it prints `gh run delete` lines; after waldo's OK the session runs the approved ones. (waldo)
- P6. `--out` is required and must be outside the repo; matches are masked to their first 3 characters. (waldo)
- P7. The scan reads every branch and tag on origin plus PR bodies, PR and review comments, issues and their comments and release notes; local-only branches are skipped. (waldo)
- P8. The go-public work is three slices that may run in parallel: 196 scan, 197 README, 198 guide. (waldo chose three parallel parts; the slice queue runs parts of one spec in order, so they are three slices.)
- P9. The iFacto theme stays; going public waits for iFacto's OK, asked by waldo. (waldo)
- P10. After 196 lands, waldo writes the term file and gives its path; the session runs the scan on the real repo and walks him through the report. Nothing changes without his OK. (waldo)

## Tests (Red first)

`tests/publicCheck.test.ts` (pure functions):
- `mask('iFacto')` is `iFa***`; `mask('ab')` is `ab***`.
- `loadTerms('# c\n\n Acme \nBeta\n')` is `['Acme', 'Beta']`.
- `findInText('x sk-ant-' + 'a'.repeat(30), BUILT_IN_PATTERNS, [])` has one item with key `anthropic-key`, masked `sk-***`, line 1.
- `findInText` with `sk-ant-...` does not also report `openai-key`.
- `findInText('ghp_' + 'A'.repeat(36))` reports `github-token`; `ghp_[redacted]` reports nothing.
- `findInText('a@users.noreply.github.com noreply@anthropic.com me@ifacto.be')` reports exactly one item: key `email`, masked `me@***`.
- `findInText('/Users/runner/work /Users/alice/x C:\\Users\\bob\\y')` reports two `home-path` items, `/Us***` each, not the runner one.
- `findInText('ip 192.168.1.20 and 8.8.8.8')` reports one `private-ip`.
- `findInText('line1\nACME corp', [], ['acme'])` reports key `term #1`, line 2 (case-insensitive).
- `findInText('a.b', [], ['a.b'])` matches; `findInText('axb', [], ['a.b'])` does not (literal).

`tests/publicCheckCli.test.ts` (a temp git repo with an `origin` bare remote, `DOZER_PUBLIC_CHECK_GH` = `tests/fakes/fakeGhPublic.mjs`, which answers `auth status`, the API paths of rule 4 from env JSON, `run view --log` from env, and appends every call to `FAKE_GH_LOG`):
- `--out` inside the temp repo: exit 4, stderr `public-check: --out must be outside the repository`, no file written.
- No `--out`: exit 2, stderr starts `public-check: usage:`.
- Fake `auth status` exits 1: exit 3 with the gh message.
- A committed then deleted file holding a term, pushed to origin: the report's `## History` has `term #1` with count 1; `## Files` has nothing for it; the term text appears nowhere in the report.
- A commit only on a local branch (not pushed) holding a token: not in the report.
- A PR comment fixture with an e-mail: `## GitHub text` lists its `html_url`.
- Two runs, one log with `/Users/alice/`: `## CI logs` lists only that run and `## Runs to delete` holds exactly `gh run delete <that id> -R <repo>`.
- A run whose fake `run view` exits 1 with `log not found`: counted under `## Log gone`, exit code unaffected.
- No findings anywhere: exit 0; one finding: exit 1.
- Read-only: every line of `FAKE_GH_LOG` is `auth status`, `api <path>` without `-X`, `--method`, `-f`, `-F`, or `run view <id> ... --log`; and `git status --porcelain` of the temp repo is unchanged after the run.

Mutation: make `runPublicCheck` read history with `git rev-list --all` instead of the origin refs and tags; the test "A commit only on a local branch ... not in the report" must fail.

## Smoke

No app launch: this slice is a script. Run it on the temp repo of the CLI test by hand once with `--skip-ci-logs` and the fake gh, and read the report. Never run it against the real repo in the slice (P10 is waldo's step with the session).

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Shared one-line edits: `docs/slices/STATUS.md` row, `docs/slices/README.md` row (by the spec), the dev log (`README.md`, or `docs/DEVELOPMENT.md` if 197 landed first): one paragraph "Go-public scan (slice 196)" with the command.

## Manual steps for waldo

1. Write the term file outside the repo (for example `~/Documents/dozer-public-terms.txt`): customer names, colleague names, internal host names, anything you do not want public. One per line.
2. `git fetch origin --prune --tags '+refs/pull/*/head:refs/remotes/origin/pr/*'` in the checkout, then tell the session the term file's path; the session runs `node scripts/public-check.mjs --out ~/Documents/dozer-public-check.md --terms <path>` (P10).
3. Go through the report with the session and decide per finding (P1); approve the `gh run delete` lines you want run.

## Done when

The README rules of `docs/slices/README.md`, the `STATUS.md` row `done`, a LAND from `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
