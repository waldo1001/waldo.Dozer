---
slice: 195
title: Christmas hat on the upright
depends: 190f
owns.195: tests/seasonalChristmasHat.test.ts
edits.195: resources/seasonal/christmas.svg, resources/seasonal/christmas.png, src/renderer/src/seasonal/packs/christmas.tsx
---

# Slice 195: Christmas hat on the upright

`queued`, released by waldo 2026-12-18 (P1 = decision 2200). Depends on: 190f (done). Decisions: 2137-2153 (Dozer, the D), P1 below.
Owns: see the frontmatter. One part. Lands before the 1.0.0 tag.

## Goal

In the Christmas period (1 December to 6 January) the Santa hat sits on the teal upright of the D, like the Sinterklaas mitre, so the orange
and blue curves stay visible in the sidebar mark and the Dock icon. Out of scope: the other packs, the hat's shape and colours.

## Verified against the code (2026-12-18, 5aac053)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Dock icon's hat sits at `translate(330 -40) rotate(18 260 235)`, 520 x 470, inside a group `translate(100 100) scale(0.8047)` | `resources/seasonal/christmas.svg` | It covers the start of the orange curve; B1 moves it |
| In tile coordinates the teal upright spans x 282 to 386 (`M334 230 V794`, stroke 104); the orange curve starts at x 434 | `christmas.svg`, `resources/icon.svg` | In group coordinates: upright x 226 to 355, orange from x 415 (`(x - 100) / 0.8047`) |
| The sidebar hat is `left: 7, top: -11, width: 22, height: 20, rotate(18deg)` over the 22 px mark | `src/renderer/src/seasonal/packs/christmas.tsx:7` | It hides most of the D at 22 px (waldo's screenshot, 2026-12-18) |
| In the 22 px mark the upright spans x 4.9 to 7.6 and the orange curve starts at x 8.9 (`(x - 100) / 824 * 22`) | `src/renderer/src/seasonal/SeasonMark.tsx:9` (viewBox `100 100 824 824`) | B2's limits |
| The Sinterklaas mitre is the model: Dock `translate(150 -40)`, 300 x 425, no rotation; mark `left: 5, top: -9, width: 11, height: 16` | `resources/seasonal/sinterklaas.svg`, `packs/sinterklaas.tsx:7` | Same place for the hat |
| `scripts/build-seasonal-icons.sh` renders every `resources/seasonal/*.svg` to a committed 1024 px PNG | the script | Rerun it after B1; only `christmas.png` may change |

## Behaviour

**B1. Dock icon (`resources/seasonal/christmas.svg`).** The hat's `<g>` inside the scaled group gets a new transform and size so that, in group
coordinates, its horizontal centre lies within the upright (x 226 to 355) and its right edge is at most x 415, the top stays at y -40 or below
the tile edge as the mitre does, and its rotation is between -20 and 20 degrees. Start from `translate(150 -40) rotate(-12 150 135)` with
`width="300" height="270"` and adjust by eye. Then run `scripts/build-seasonal-icons.sh`; commit only `christmas.svg` and `christmas.png`
(revert any other PNG it rewrote byte-for-byte differently).

**B2. Sidebar mark (`SantaHat` in `src/renderer/src/seasonal/packs/christmas.tsx`).** New style with `left + width <= 10`, its centre
(`left + width / 2`) between 4.9 and 7.6, rotation between -20 and 20 degrees, and `top` between -11 and -6 so the hat rises above the mark as the
mitre does. Start from `left: 1, top: -8, width: 9, height: 8, transform: 'rotate(-12deg)'`. Update the doc comment above it ("on the teal
upright, like the Sinterklaas mitre").

## Interfaces

None.

## Decisions

**P1** = decision 2200: waldo chose on 2026-12-18 to put the Santa hat on the teal upright, like the Sinterklaas mitre, before the 1.0.0 tag.

## Tests (Red first)

New file `tests/seasonalChristmasHat.test.ts`:

1. Read `resources/seasonal/christmas.svg`, parse the hat group's `translate(x y)`, optional `rotate(a ...)` and the inner `<svg>` `width`:
   `x + width / 2` is between 226 and 355, `x + width` is at most 415, `|a|` is at most 20.
2. Render `<SantaHat />` through the pack's `MarkObject` (as `tests/seasonalUi.test.ts` renders packs) and read its inline style:
   `left + width <= 10`, `left + width / 2` between 4.9 and 7.6, the rotation in `transform` between -20 and 20 degrees, `top` between -11 and -6.
3. `resources/seasonal/christmas.png` is a 1024 x 1024 PNG (PNG signature and IHDR size).

**Mutation:** set the sidebar hat back to `left: 7, width: 22`. Test 2 must fail.

## Smoke

Launch a test copy with the date in the Christmas period (as the seasonal smoke of slice 165 does, scratch `DOZER_HOME`, scratch
`--user-data-dir`, `DOZER_TEST_COPY=1`, fake SDK) and screenshot the sidebar mark: the hat sits on the teal upright, the orange and blue curves
are visible. Look at `christmas.png` at 1024 and at 64 px.

## User guide and changelog

Nothing visible to the user beyond the icon itself; no guide or changelog line.

## Files

Owned: `tests/seasonalChristmasHat.test.ts`. Edited: `resources/seasonal/christmas.svg`, `resources/seasonal/christmas.png`,
`src/renderer/src/seasonal/packs/christmas.tsx`. Shared: `docs/slices/STATUS.md` (row 195).

## Done when

The README rules hold, the `STATUS.md` row says done, the reviewer returned LAND, and it landed through a PR before the 1.0.0 tag.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
