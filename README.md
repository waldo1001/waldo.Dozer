# waldo.Claunes.Agents

Personal Mac app: one window for several Claude accounts, chat-first Claude Code sessions, a Needs me queue and a
permanent searchable archive. Private and not for distribution (see `DECISIONS.md`, decision 38).

Status: phase 0. The app opens a window that checks its search database and bundled Claude Code binary.

## Requirements

Apple Silicon Mac and Node 24.

## Run

```sh
npm install
npm run dev        # development window
npm test           # unit tests
npm run typecheck
npm run app        # unsigned dist/mac-arm64/Claunes Agents.app
```

Signed build, notarized when credentials are given:

```sh
scripts/release.sh "Developer ID Application: Dynex (92A2K3Q7NH)" [notarytool-keychain-profile]
```

Pushing tag `v$(cat VERSION)` builds a GitHub release. It needs these repository secrets: `MACOS_CERT_P12`,
`MACOS_CERT_PASSWORD`, and `NOTARY_KEY_P8` + `NOTARY_KEY_ID` + `NOTARY_ISSUER`.

## Docs

- `DECISIONS.md`: every decision and the spike results.
- `docs/SDK-FACTS.md`: verified Agent SDK, CLI and config-file facts.
- `docs/slices/`: the development slices, their waves and status; `.claude/skills/claunes-slice` is how one gets done.
