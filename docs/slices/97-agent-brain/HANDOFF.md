# Agent Brain - handoff for implementation

`Main.dc.html` is a design prototype exported from a design canvas. It is the reference for look and behaviour, not app code. Do not try to run it as-is: the `<x-dc>` markup, the `{{holes}}`, `<sc-for>`, `<sc-if>` and the `DCLogic` base class belong to the canvas runtime (`./support.js`), which is not included.

## What the view is

An animated "brain" view for a desktop app (Electron, dark and light mode) that monitors AI coding agents across several accounts.

- Agents are neurons. Core color = runtime (Claude, Codex, Copilot). Size = tokens used.
- State: working = soft pulse, waiting for the user = amber throb with expanding rings (brightest thing on screen), idle = dim, done = hollow and slowly fading, error = red ring and flicker. Unread result = small blue dot.
- Nesting = thick synapse from parent to child. New children grow out of their parent.
- Monitoring = thin synapse with a spark travelling from the watcher to the watched agent. Dotted when it crosses accounts.
- Accounts = soft colored regions (lobes). Intensity = the higher of 5-hour and weekly usage. Two thin arcs at the top edge show both limits (thicker = 5-hour, thinner = weekly).
- Positions are stable: the layout settles once, and only relaxes a little when an agent appears or disappears.
- Labels: always visible for waiting agents, otherwise a hover card (title, state, last output line or the pending permission question). Click opens the agent.
- "Needs me only" dims everything except waiting agents.
- Two variants from the same code: 2D glow, and 3D (slow orbit or sway, pauses on hover, drag to turn).

## Where things are in the file

Everything is in the `<script type="text/x-dc">` block at the bottom.

| Function | What it does | Port? |
|---|---|---|
| `data(big)` | Hardcoded sample data: accounts, agents, monitor links (6 or 30 agents) | Replace with the real agent feed |
| `build()`, `addNode()` | Turns data into nodes: radius from tokens, depth, z offset for 3D, intro timing | Port |
| `relax(M, iterations)` | Settle-once layout: pull to the account centre, push overlapping nodes apart (wider gap across accounts), parent-child springs | Port |
| `lobes()` | Lobe centre and radius from the members' settled positions | Port |
| `spawn()` | Adds a child at its parent's position, then a short `relax` so the rest barely moves | Port the idea for agent-appears events |
| `frame(now)` | One animation frame on a 2D canvas: projection (2D or 3D), lobes, limit arcs, synapses, sparks, neurons per state, then moves the DOM buttons onto their neurons | Port |
| `hoverOn()`, `renderVals()` | Hover card position, theme tokens, per-agent handlers, open/allow/deny | Rebuild in the app's own UI framework |

## Things worth keeping

- One `<canvas>` for all visuals, with real `<button>` elements positioned on top for hover, focus and click. Keeps it keyboard and screen-reader reachable.
- Layout runs in a fixed 1000 x 600 design space and is scaled to the stage, so it does not re-settle on resize.
- Node positions ease toward their targets (`tx`, `ty`), so a re-relax never jumps.
- Alpha values are clamped and formatted before going into color strings (the `A()` helper). Tiny floats in exponent notation make canvas gradients throw.
- Theme: all canvas colors are picked per frame from a dark or light set near the top of `frame()`. Glows use additive blending in dark mode and normal blending in light mode.

## Sample data caveats

- Account A at 72% and Account B at 18% (5-hour) are from the brief. The weekly percentages are placeholders.
- Accounts C and D and the extra agents in the 30-agent set are invented to test density.
- "Needs me only" currently keeps waiting agents only. Errors are dimmed too.
