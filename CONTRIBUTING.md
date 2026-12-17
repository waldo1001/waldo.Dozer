# Contributing

Thanks for wanting to help. Claunes is built by one person with a small group of collaborators, and the bottleneck is review
time, not code. These rules keep that manageable.

## What is welcome

- **Bug reports.** Open an issue with what you did, what you expected and what happened, plus the Claunes version
  (shown at the top of Settings) and your macOS or Windows version. Never paste tokens, keys or the contents of a config folder.
- **Bug fixes.** A pull request that fixes a reported bug, with a test that fails without the fix.

## What needs an issue first

Features, UI changes, new providers and architecture changes start as an issue. Every design choice is recorded in
`DECISIONS.md` and made by waldo; a pull request for one of these without an agreed issue is closed without review.

## Pull requests

- At most 3 open pull requests per person.
- Keep a pull request to one change, follow the safety rules in `CLAUDE.md`, and run `npm test` and `npm run typecheck`
  before you open it.
- Every change to main needs waldo's approval; nobody merges their own pull request.
- Collaborators work through the slice workflow in `docs/slices/README.md`.

## Licence

By contributing, you agree that your contribution is licensed under the MIT License of this repository. There is no CLA.
The names and icons are not covered by that licence: see `TRADEMARK.md`.
