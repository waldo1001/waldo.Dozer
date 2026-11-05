# Slice 12: Model and permission mode pickers, plan mode, telemetry switch

Wave 3. Depends on: 08, 05 merged. Decisions: 13, 21, 36, 39. Owns `src/renderer/src/chat/pickers/**`; may edit
`ProfileForm.tsx` (slice 05) to use the model picker.

## Goal

Per session: a model picker and a permission mode picker in the session header, including plan mode; per profile:
the same as defaults. The telemetry switch exists from slice 05; this slice only verifies it is honoured end to end.

## Facts

`Query.supportedModels()` returns `ModelInfo[]` (`value`, `displayName?`, `description?`, `resolvedModel?`);
`setModel(model?)` and `setPermissionMode(mode)` act on the live session (`docs/SDK-FACTS.md`, "Starting a session").
Modes offered: `default` ("Ask"), `acceptEdits` ("Accept edits"), `plan` ("Plan"), `auto` ("Auto"), `dontAsk`
("Don't ask"). Never `bypassPermissions`.

## Files

- `src/main/sessions/manager.ts`: add `supportedModels(sessionId)` (cached per profile after the first live session;
  before any session, return a static fallback list `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` with a
  note "from the SDK once a session runs"). Add `api.sessions.models(profileId)` to `contracts.ts`.
- `src/renderer/src/chat/pickers/ModelPicker.tsx`, `ModePicker.tsx`: compact menus in the session header; changing
  them calls `api.sessions.setModel` / `setPermissionMode` and the summary event updates the header.
- `ProfileForm.tsx`: replace the free-text default model with `ModelPicker` in "default" style.
- Plan mode: when mode is `plan`, the header shows a "Plan" chip; `ExitPlanMode` arrives as a permission request with
  `toolName === 'ExitPlanMode'` whose input holds the plan text: render it as a card with the plan as markdown and the
  buttons "Approve" (allow) and "Keep planning" (deny with the note). Add this to slice 07's `PermissionCard` through a
  new `PlanCard.tsx` in this slice's folder and one `if` in `ChatPane` (allowed edit, one line).

## Tests

Pure: mode label mapping and the exclusion of `bypassPermissions`; the fallback model list; the plan card's
`updatedInput` building.

## Smoke

Scratch home, real default profile read-only: start a session in plan mode with "Plan how to add a README to this
folder, then exit plan mode", approve the plan card, switch the model mid-session through the picker and confirm the
next `assistant_message` reports the new model.

## Done when

README rules; this completes the MVP. The final message lists what waldo should try during the week of use.
