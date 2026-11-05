# Slice 05: App shell, sidebar and profile screens

Wave 2. Depends on: 02, 03, 04 merged. Decisions: 2, 3, 10, 11, 14, 17, 18, 19, 39. Owns `src/renderer/src/shell/**`,
`src/renderer/src/profiles/**`, `src/renderer/src/App.tsx`, `src/renderer/src/styles.css`.

## Goal

The window layout: sidebar on the left (profiles with colors, later the session tree from slice 08), detail on the
right. Profile create, edit, delete, login with account confirmation, share-from settings, MCP drift view with sync,
and a settings screen that keeps the diagnostics view.

## Files

- `src/renderer/src/shell/Layout.tsx`: sidebar (260 px, resizable 200..400, remembered in `localStorage`), detail area, a
  top strip under the traffic lights (`titleBarStyle: 'hiddenInset'` is set, so leave 38 px of drag region: `-webkit-app-region: drag`).
- `src/renderer/src/shell/Sidebar.tsx`: profiles list with color dot, icon, name, auth badge (green dot logged in, orange
  "needs login", grey unknown), a "+" button. Selecting a profile shows its screen. Slice 08 inserts the Needs me
  section and the session tree above/below; leave `children` slots `top` and `tree`.
- `src/renderer/src/shell/store.ts`: a small React context holding `profiles`, `authByProfile`, with `refresh()` and
  subscriptions to `profile:auth` events through `api.on`.
- `src/renderer/src/profiles/ProfileForm.tsx` (create and edit): name, color (8 swatches + custom), icon (one emoji or
  letter), share from (select of other profiles that have no `shareFromId`, plus "nothing"), shared items checklist
  (all six checked by default when a share-from is chosen, decision 9), telemetry switch (decision 39), default model
  (free text with hint, slice 12 turns it into a picker), default permission mode (select without `bypassPermissions`).
- `src/renderer/src/profiles/ProfileScreen.tsx`: account card (email, org, subscription, last check, warnings), buttons
  Log in / Log out / Check now; the login flow: a sheet that shows the hint "Sign out of claude.ai in your browser or use
  a private window if the wrong account is signed in there", streams the CLI output lines, and afterwards shows the
  resulting account with "That's right" / "Wrong account, log out" (decision 17). MCP section: table of servers from
  `api.mcp.drift()`, each missing server offers "Copy here" with a warning icon and confirm text when `hasSecrets`.
  Delete button with confirmation naming the Trash (decision 19); hidden for the default profile.
- `src/renderer/src/shell/SettingsScreen.tsx`: the diagnostics rows from phase 0 and the app version.
- `App.tsx`: routes between profile screen, settings, and a placeholder detail ("Pick a session") that slice 08 replaces.

## Behaviour

1. First run with no profiles beyond the default shows the default profile selected with a short explanation of what a
   profile is and a "New profile" call to action.
2. Errors from `api.*` show inline near the action, never as `alert()`.
3. All lists re-render from events; no polling in the renderer.

## Tests

Pure modules only: `src/renderer/src/profiles/validation.ts` (mirror of slice 02's rules for instant feedback) and the
`store.ts` reducer. Components are checked in the smoke step.

## Smoke

Scratch `CLAUNES_HOME`. Create `Test-Shell` sharing skills from the default, see the badge, open MCP drift, delete
the profile, confirm it went to the Trash. Logging in is listed for waldo.

## Done when

README rules; remove the `?fixture=chat` hook from `App.tsx` only if slice 08 has already wired a real session view;
otherwise keep it reachable from the settings screen as "Chat fixture".
