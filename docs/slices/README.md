# Slices

The MVP is cut into slices that a Sonnet session completes on its own, one slice per session, several sessions in
parallel. Each slice spec is self-contained: goal, facts, files it owns, interfaces, behaviour, tests to write first,
smoke check, and a done checklist. The workflow is the `claunes-slice` skill in `.claude/skills/`.

Read before any slice: `DECISIONS.md` (the rules), `docs/SDK-FACTS.md` (verified SDK and CLI facts), `CLAUDE.md`.

## Waves and dependencies

| Wave | Slice | Depends on | Owns (no other slice edits these) |
|---|---|---|---|
| 1 | [01 Database](01-database.md) | foundations | `src/main/db/**`, `tests/db*.test.ts` |
| 1 | [02 Profiles](02-profiles.md) | foundations | `src/main/profiles/**`, `src/main/ipc/profiles.ts`, `tests/profiles*.test.ts`, `tests/links*.test.ts` |
| 1 | [03 Auth](03-auth.md) | foundations | `src/main/auth/**`, `src/main/ipc/auth.ts`, `tests/auth*.test.ts` |
| 1 | [04 MCP drift](04-mcp-drift.md) | foundations | `src/main/mcp/**`, `src/main/ipc/mcp.ts`, `tests/mcp*.test.ts` |
| 1 | [06 Session manager](06-session-manager.md) | foundations | `src/main/sessions/**`, `src/main/ipc/sessions.ts`, `tests/sessions*.test.ts` |
| 1 | [07 Chat UI](07-chat-ui.md) | foundations | `src/renderer/src/chat/**`, `tests/chat*.test.ts` |
| 1 | [09 Archive copy](09-archive-copy.md) | foundations | `src/main/archive/copy/**`, `tests/archiveCopy*.test.ts` |
| 2 | [05 App shell](05-app-shell.md) | 02, 03, 04 | `src/renderer/src/shell/**`, `src/renderer/src/profiles/**`, `src/renderer/src/App.tsx`, `src/renderer/src/styles.css` |
| 2 | [08 Overview](08-overview.md) | 06, 07, 02 | `src/main/overview/**`, `src/renderer/src/overview/**`, `tests/overview*.test.ts`; may extend `src/main/sessions/manager.ts` |
| 2 | [10 Archive index](10-archive-index.md) | 01, 09 | `src/main/archive/index/**`, `src/main/ipc/archive.ts`, `src/main/db/migrations/002_*.ts`, `tests/archiveIndex*.test.ts` |
| 3 | [11 Archive browser](11-archive-browser.md) | 10, 07, 05 | `src/renderer/src/archive/**`, `src/main/archive/export.ts`, `src/main/archive/replay.ts` |
| 3 | [12 Pickers](12-pickers.md) | 08, 05 | `src/renderer/src/chat/pickers/**`; may edit `ProfileSettings` from 05 |
| 4 | [14 Accounts and profiles](14-accounts.md) | MVP | 14a, 14b, then 14c |
| later | [13, 15, 16](99-after-mvp.md) | MVP in use for a week | spec before starting |
| next | [17 Right panel](17-right-panel.md) | 14c, 24b; 17c also P-5 by waldo | see the spec; 17a, then 17b, then 17c |
| next | [19 Account extensions](19-account-extensions.md) | 14c, decision 80 | see the spec; 19a, then 19b, then 19c |
| now | [18 Harness](18-harness.md) | nothing; 18a and 18b run in parallel | `.github/workflows/**`, `scripts/{setup-release-secrets,bump-version,deploy}.sh`, `.claude/skills/claunes-{release,deploy}/**`, `tests/{version,bumpVersionScript,ciWorkflow,deployScript}*.test.ts`, `tests/fakes/fakeAppBundle.ts`; 18b edits `src/main/index.ts` (single instance) |
| 5 | [20 Default profile per space](20-space-default-profile.md) | spaces (decisions 77, 78), decision 88 | `src/main/db/migrations/007_*.ts`, `src/main/spaces/**`, `src/renderer/src/spaces/**`, `src/renderer/src/overview/{prefill,pinDefault}.ts`, `NewSessionDialog.tsx`, `OverviewProvider.tsx`, `scripts/eval-window.mjs`, `tests/spaces*.test.ts`; one-line edits to `contracts.ts`, `migrations/index.ts`, `ipc/sessions.ts`, `overview.css` |
| queued | [22 Account handover](22-account-handover.md) | 14c, 20, decision 90, probe M1 by waldo | see the spec; 22a (main, `src/main/handover/**`, migration 8), then 22b (`src/renderer/src/handover/**`) |
| queued | [21 Session tabs and panes](21-session-tabs.md) | 08, 12, 14c, 20, decision 99 | 21a main (`sessions.setVisible`, a set in `src/main/overview/viewed.ts`), then 21b renderer (tabs, two panes, shortcuts, `claunes.workspaces`); never in parallel with 25 or 24b (`SpacesSection.tsx`, `SessionView.tsx`); see the spec for shared-file edits |
| done | [23 Sidebar collapse and account filter](23-sidebar-collapse-and-account-filter.md) | 14c, spaces (77, 78); after 21 if released first; waldo's release | `src/renderer/src/shell/{sidebarSections.ts,Sidebar.tsx,store.ts,ShellProvider.tsx}`, `src/renderer/src/spaces/sessionFilter.ts`, `tests/{sidebarSections,spacesSessionFilter}.test.ts`; edits the `SpacesSection` function, appends to `spaces.css` and `styles.css` |
| 6 | [24 Terminal and Run](24-terminal.md) | 14c, decisions 80, 93-96, 98; never in parallel with 17b, 21b | 24a main (`src/main/terminal/**`, `src/main/ipc/terminal.ts`, node-pty), then 24b renderer (`src/renderer/src/panel/**` frame, `src/renderer/src/terminal/**`, `src/shared/runnable.ts`, `chat/runScript.tsx`); see the spec for shared-file edits |
| done | [29 Earlier messages after a restart](29-session-history.md) | 06, 11, 22; decision 101 | `src/main/sessions/history.ts`, `tests/sessionsHistory{,Manager}.test.ts`; edits `manager.ts` (`rehydrate`, `send`, `start`, `loadEvents`), `singleton.ts`, `ipc/sessions.ts:46`, two exports in `archive/replay.ts`; main only |
| done | [25 Spaces sidebar order and collapse](25-spaces-sidebar-order-and-collapse.md) | 20, 23, decisions 77, 78, 102, 103, 107; never in parallel with 21b | `src/main/spaces/buildSpaces.ts` (comparator), `src/renderer/src/spaces/{model.ts,SpacesSection.tsx,spaces.css}`, `tests/{spacesBuild,spacesModel}.test.ts` |
| now | [27 Usage meter](27-usage-meter.md) | 06, 07, 12, 14c, 22; decision 104; never in parallel with 17b/17c, 21b, 24b | `src/main/usage/**`, `src/main/appSettings/**`, `src/main/ipc/{usage,settings}.ts`, `src/renderer/src/chat/{UsageBandView.tsx,usageBand.ts,useAccountUsage.ts}`, `scripts/probe-usage.ts`, `tests/{usageAdapter,usageMeter,usageSessions,usageBand,appSettings}.test.ts`; one-concern edits to `manager.ts`, `sdkClient.ts`, `singleton.ts`, the fakes, `ChatPane.tsx`, `SessionView.tsx`, `SettingsScreen.tsx`, `chat.css`, `contracts.ts`, `ipc.ts`, `ipc/index.ts` |
| queued | [28 Handover follow-ups](28-handover-followups.md) | 22, decisions 90, 91; waldo's release (P1-P7); 28b after probe P-C (M1) | 28a then 28b: `tests/handover{SendRace,Retry}.test.ts`, `scripts/probe-failed-fork.ts`; edits `manager.ts` (`send`, `launch`, `onTurnResult`, `pump`, `handOver`, `handoverCheck`), `singleton.ts` (one dep); main only; never in parallel with 26 or 27 (usage meter) |
| now | [26 Dev loop](26-dev-loop.md) | 18a, 18b | 26a then 26b; see the spec's frontmatter |
| done | [30 Spaces are repos](30-spaces-are-repos.md) | 20, 23, 25; released (decision 112); never in parallel with 21b | `src/main/spaces/{folderClass,buildSpaces,service,instance}.ts`, `tests/{spacesFolderClass,spacesBuild,spacesDb}.test.ts`; see the spec's frontmatter for one-concern edits |
| now | [32 Composer drafts survive navigation](32-composer-drafts.md) | 07, 08, 21b; released (decisions 120-132) | `src/renderer/src/chat/{drafts.ts,useDraft.ts}`, `tests/{chatDrafts,chatComposerDraft}.test.ts`; see the spec's frontmatter for one-concern edits; renderer only |
| now | [33 Usage section in the right panel](33-usage-panel-section.md) | 24b, 27; released (decisions 156-170) | `src/renderer/src/usage/**`, `tests/{usageModel,usageFold,usageSectionView}.test.ts`; removes the band of slice 27; see the spec's frontmatter for one-concern edits; renderer only |
| now | [34 Subagent conversation view](34-subagent-conversation-view.md) | 29; released (decisions 171-182); 34b also the probe by waldo | `src/main/sessions/subagentHistory.ts`, `scripts/probe-subagent-text.ts`, `tests/sessions{SubagentHistory,ForwardText}.test.ts`; edits `archive/replay.ts`, `sessions/history.ts`, `sessions/manager.ts`, `sessions/devFakeSdk.ts` |
| now | [35 Transcript emphasis](35-transcript-emphasis.md) | 07; released (decisions 183-195) | `src/renderer/src/chat/toolCardHead.ts`, `tests/{chatToolCardHead,chatTranscriptEmphasis}.test.ts`; see the spec's frontmatter for one-concern edits; renderer only |
| now | [37 Predefined themes](37-predefined-themes.md) | 33, 35; released (decisions 205-237, 250-252) | 37a, then 37b, then 37c: `src/shared/themes.ts`, `src/renderer/src/theme/**`, `tests/theme*.test.ts`; see the spec's frontmatter for one-concern edits, 37a includes the right panel's CSS |
| now | [36 Copy button on code blocks](36-copy-code-block.md) | 07, 24b; released (decisions 197-204, 249) | `src/renderer/src/chat/{copyBlock.ts,CodeCopyButton.tsx}`, `tests/{chatCopyBlock,chatCopyButton}.test.ts`; edits `chat/Markdown.tsx`, `chat/chat.css`, `panel/files/FilesTab.tsx`; renderer only |
| now | [38 Clean copy](38-clean-copy.md) | 07; released (decisions 239-248) | `src/renderer/src/copy/{cleanCopy,installCleanCopy}.ts`, `tests/{copyClean,copyListener}.test.ts`; edits `main.tsx` (one import, one call); renderer only |
| now | [39 Clean copy: hidden and empty content](39-clean-copy-hidden-empty.md) | 36, 38; released (decisions 253-257) | `tests/copyHiddenEmpty.test.ts`; edits `src/renderer/src/copy/{cleanCopy,installCleanCopy}.ts`, `tests/copyListener.test.ts`; renderer only |
| now | [40 Test copy home guard](40-test-copy-home-guard.md) | released (decisions 258-263, 291-293) | `src/main/platform/homeGuard.ts`, `tests/{homeGuard,smokeRestart}.test.ts`; edits `src/main/index.ts`, `scripts/smoke.sh`, and wording in specs 28 and 37, the template, skills, agents, `CLAUDE.md`, `README.md`; holds 37c until it lands |
| now | [41 Clean copy keeps visible whitespace](41-clean-copy-visible-whitespace.md) | 39; released (decisions 264-267) | `tests/copyWhitespace.test.ts`; edits `src/renderer/src/copy/cleanCopy.ts`; renderer only |
| now | [42 Slash command menu](42-slash-command-menu.md) | 07, 14c, 32; released (decisions 268-290) | 42a then 42b: `src/shared/slashCommands.ts`, `src/main/sessions/{commandCatalog,commandList}.ts`, `src/renderer/src/chat/{slashMenuLogic.ts,SlashMenu.tsx,useCommands.ts}`, `scripts/probe-slash-commands.ts`; see the spec's frontmatter for one-concern edits |
| now | [43 Backtick formatting](43-backtick-formatting.md) | 07, 32, 36, 42b; released (decisions 295-312) | 43a then 43b: `src/renderer/src/chat/{backticks.ts,UserText.tsx,ComposerMirror.tsx}`, `tests/{chatBackticks,chatUserText,chatComposerMirror}.test.ts`; see the spec's frontmatter |
| done | [44 Link cursor](44-link-cursor.md) | 07, 43; never in parallel with 43; released (decisions 313-316) | `tests/chatLinkCursor.test.ts`; edits `src/renderer/src/chat/{Markdown.tsx,chat.css}`; renderer only |
| done | [45 Plain chat on any account](45-plain-chat.md) | 14c, 17c, 19c, 21b, 22, 24b, 33, 42b; released (decisions 317-344) | 45a, then 45b, then 45c: `src/main/sessions/chat.ts`, `src/shared/chat.ts`, `src/renderer/src/chats/**`, `scripts/probe-chat-options.ts`; see the spec's frontmatter for one-concern edits |
| now | [46 Keep the Mac awake](46-keep-mac-awake.md) | 17c, 27, 37c; released (decisions 345-357) | `src/main/keepAwake/**`, `tests/keepAwake.test.ts`; see the spec's frontmatter for one-concern edits |
| now | [47 Open the folder in VS Code](47-open-in-vscode.md) | 17b, 45; released (decisions 358-365) | `src/main/files/vscode.ts`, `tests/{filesVsCode,panelOverviewVsCode}.test.ts`; see the spec's frontmatter for one-concern edits |
| now | [48 Session links](48-session-links.md) | 22, 45; released (decisions 366-389) | 48a then 48b: `src/shared/sessionLinks.ts`, `src/main/sessionLinks/**`, migration 9, `src/renderer/src/sessionLinks/**`, `scripts/probe-session-links.ts`; see the spec's frontmatter for one-concern edits |
| now | [50 Auto-update](50-auto-update.md) | 18b, 46; released (decisions 406-421) | 50a then 50b: `src/main/updates/**`, `src/main/ipc/updates.ts`, `src/renderer/src/updates/**`, `scripts/probe-detached-helper.mjs`; see the spec's frontmatter for one-concern edits |
| now | [49 Usage on the account and profile screens](49-account-usage.md) | 27, 33; released (decisions 390-405); M1 probe not blocking | 49a then 49b: `src/main/usage/usageRun.ts`, `scripts/probe-usage-noprompt.ts`, `src/renderer/src/usage/{UsageCard.tsx,usageCard.ts,useUsageStatus.ts}`; see the spec's frontmatter for one-concern edits |
| now | [51 Sidebar action icons and active spaces](51-sidebar-action-icons.md) | 25, 30, 45; released (decisions 422-432) | `src/renderer/src/sidebarActions/**`, `tests/{sidebarActions,sidebarActionsView}.test.ts`; see the spec's frontmatter for one-concern edits; renderer only |
| now | [52 Pinned prompt](52-pinned-prompt.md) | 07, 17c, 43; released (decisions 433-443) | `src/renderer/src/chat/{pinnedTurns.ts,PinnedPrompt.tsx}`, `tests/{chatPinnedPrompt,chatPinnedPromptView}.test.ts`; edits `chat/MessageList.tsx`, `chat/chat.css`; renderer only |
| now | [54 Copy path of a space](54-copy-space-path.md) | 48, 51; released (decisions 467-472) | `src/renderer/src/spaces/CopyPathItem.tsx`, `tests/spacesCopyPath.test.ts`; edits `spaces/SpacesSection.tsx` |
| now | [55 iFacto theme](55-ifacto-theme.md) | 37; released (decisions 473-484) | `src/renderer/src/theme/ifacto/**`, `tests/themeIfacto.test.ts`; edits `shared/themes.ts`, `theme/{runtime.ts,ThemeCard.tsx}`, `shell/Layout.tsx`, `env.d.ts`, three theme tests; renderer and shared only |
| now | [56 Branch of a space](56-space-branch.md) | 17b, 21b, 30, 51; released (decisions 485-493) | `src/main/spaces/branch.ts`, `src/renderer/src/spaces/BranchLabel.tsx`, `tests/{spacesBranch,spacesBranchView}.test.ts`; edits `Space` in contracts, `spaces/{service,instance}.ts`, `spaces/{useSpaces.ts,SpacesSection.tsx,spaces.css}`, `workspace/{TabStrip.tsx,SpaceWorkspace.tsx,workspace.css}` |
| now | [57 Changes and diff of a space](57-space-changes.md) | 56; released (decisions 496-512) | 57a: `src/main/git/{run,changes}.ts`, `ipc/git.ts`, `spaces/useSpaceChanges.ts`; 57b: `src/main/git/{diff,diffWindow}.ts`, `platform/mainWindow.ts`, `src/renderer/src/diff/**`; see the spec's frontmatter for edits |
| now | [58 Custom themes](58-custom-themes.md) | 55; released (decisions 513-538) | 58a, then 58b, 58c, 58d: `src/shared/{themeRecipe,customThemes,themeContrast}.ts`, `src/renderer/src/theme/{ThemeEditor.tsx,editor.css,fx.css,backdrops/**}`; see the spec's frontmatter for one-concern edits |
| now | [59 Skip a question by writing](59-skip-question-by-writing.md) | 07, 32; released (decisions 540-548); probe P-A by waldo before landing | `scripts/probe-skip-question.ts`, `tests/{sessionsSkipQuestion,chatSkipQuestion}.test.ts`; edits `sessions/manager.ts`, `chat/{Composer.tsx,QuestionCard.tsx,answers.ts}`, `shared/contracts.ts` (add-only) |
| now | [60 Tasks pane and compact usage](60-tasks-pane.md) | 17c, 24b, 33; released (decisions 550-570) | 60a then 60b: `src/renderer/src/panel/overview/{Tasks.tsx,TasksRow.tsx,TasksModel.ts,Tasks.css,tasksFold.ts}`, `src/renderer/src/usage/UsageRing.tsx`, `tests/{tasksPane,tasksPaneView,usageRings}.test.ts`; see the spec's frontmatter for one-concern edits; renderer only |
| now | [61 Show all and Show fewer in the Spaces header](61-spaces-head-toggle.md) | 51; released (decisions 572-578) | `src/renderer/src/spaces/{headToggle.ts,SpacesHeadToggle.tsx}`, `tests/spacesHeadToggle.test.ts`; edits `SpacesSection.tsx` (header, bottom links) and appends to `spaces.css`; renderer only |
| now | [62 Nested sessions](62-nested-sessions.md) | 48; released (decisions 581-604) | 62a then 62b: `src/shared/nestedSessions.ts`, `src/main/nested/**`, migration 10, `scripts/probe-nested-sessions.ts`, `src/renderer/src/nested/**`; see the spec's frontmatter for one-concern edits |
| now | [63 Claude in Chrome for sessions](63-claude-in-chrome.md) | 62; released (decisions 606-615); M1 probe by waldo before 63a lands | 63a then 63b: `src/main/sessions/chrome.ts`, `scripts/probe-chrome.ts`, `tests/{argvChrome,sessionsChrome,sessionsChromeManager,profilesChrome,profilesChromeSwitch}.test.ts`; see the spec's frontmatter for one-concern edits |
| now | [64 Tell sessions when Claude in Chrome is off](64-chrome-off-note.md) | 63; released (decisions 618-622) | `tests/sessionLinksChromeNote.test.ts`; edits `sessions/chrome.ts`, `sessionLinks/{server,instance}.ts`, `manager.ts`, SDK-FACTS; main only |
| now | [65 Codex foundation: pinned binary and probe](65-codex-foundation.md) | nothing; released (decisions 623-653); first spec of the Codex series (`docs/CODEX-ROADMAP.md`); M1 live probe by waldo after 65b | 65a then 65b: `src/main/codex/**`, `tests/fakes/fakeCodex.ts`, `scripts/probe-codex*.ts`, `scripts/probe-codex-mcp-fixture.mjs`; see the spec's frontmatter for one-concern edits |
| now | [66 Codex accounts and login](66-codex-accounts.md) | 65; released (decisions 654-669); second spec of the Codex series (`docs/CODEX-ROADMAP.md`); M1 real login by waldo after 66b | 66a then 66b: `src/shared/provider.ts`, `src/main/codex/{auth,connection,devFakeCodex}.ts`, `src/renderer/src/accounts/{provider.ts,codexLogin.ts,ProviderTag.tsx,CodexLoginSheet.tsx,provider.css}`; see the spec's frontmatter for one-concern edits |
| now | [67 Codex session probe](67-codex-session-probe.md) | 65; released (decisions 670-674); probe before the Codex Sessions spec; M1 live run by waldo after landing | `scripts/probe-codex-sessions.ts`, `tests/probeCodexSessions.test.ts`; edits `scripts/probe-codex.ts` |
| now | [68 Codex sessions and chat](68-codex-sessions.md) | 66, 67; released (decisions 675-695); third spec of the Codex series with the plain chat of row 5; M1 by waldo after 68c | 68a, 68b, 68c in order: `src/main/sessions/codex/**`, migration 11, `src/renderer/src/chat/codex/**`; see the spec's frontmatter for one-concern edits |
| now | [69 Copilot foundation: pinned SDK runtime and probe](69-copilot-foundation.md) | nothing; released (decisions 704-722); first spec of the GitHub Copilot series (`docs/COPILOT-ROADMAP.md`); M1 live probe by waldo after 69b | 69a then 69b: `src/main/copilot/**`, `tests/fakes/fakeCopilot*.{ts,mjs,js}`, `scripts/check-copilot-runtime.mjs`, `scripts/probe-copilot*.ts`, `resources/licenses/**`; see the spec's frontmatter for one-concern edits |
| now | [70 Copilot accounts and login](70-copilot-accounts.md) | 69; released (decisions 725-735); second spec of the GitHub Copilot series (`docs/COPILOT-ROADMAP.md`); M1 real login by waldo after 70b | 70a then 70b: `src/main/copilot/{auth,connection,devFakeCopilot}.ts`, `src/renderer/src/accounts/{CopilotLoginSheet.tsx,copilotLogin.ts}`; see the spec's frontmatter for one-concern edits |
| now | [72 Copilot session probe](72-copilot-session-probe.md) | 70; released (decisions 758-765); probe before the Copilot Sessions spec; M1 live run by waldo after landing | `scripts/probe-copilot-sessions.ts`, `tests/probeCopilotSessions.test.ts`; edits `scripts/probe-copilot.ts` |
| now | [74 Copilot sessions and plain chat](74-copilot-sessions.md) | 70, 72; released (decisions 774-788); fourth spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 3); M1 by waldo after 74c | 74a, 74b, 74c in order: `src/main/sessions/copilot/**`, migration 12, `src/renderer/src/chat/copilot/**`; see the spec's frontmatter for one-concern edits |
| now | [71 Codex setup probe](71-codex-setup-probe.md) | 68; released (decisions 754-757); probe before the Codex Setup spec (roadmap row 4); M1 live run by waldo after landing | `scripts/probe-codex-setup.ts`, `scripts/probe-codex-mcp-http-fixture.mjs`, `tests/probeCodexSetup.test.ts`; edits `scripts/probe-codex.ts` |
| now | [73 Codex setup](73-codex-setup.md) | 71; released (decisions 766-773); fourth spec of the Codex series; M1 by waldo after 73b | 73a then 73b: `src/main/sessions/codex/{setup,skills,mcpTranslate}.ts`, `src/renderer/src/chat/codex/codexSkillsMenu.ts`; see the spec's frontmatter for one-concern edits |
| now | [75 Codex pictures](75-codex-pictures.md) | 73; released (decisions 790-798); fifth spec of the Codex series | 75a then 75b: `src/main/sessions/codex/pictures.ts`, `src/renderer/src/chat/codex/{CodexPicture.tsx,pictureView.ts,picture.css}`; see the spec's frontmatter |
| now | [76 Codex usage and right panel](76-codex-usage-panel.md) | 75; released (decisions 799-807); sixth spec of the Codex series | 76a then 76b: `src/main/sessions/codex/{usage,panel}.ts`, `src/renderer/src/panel/overview/CodexOverview.tsx`; see the spec's frontmatter |
| now | [77 Codex history and archive](77-codex-archive.md) | 76; released (decisions 808-817); seventh spec of the Codex series | 77a then 77b: `src/main/archive/copy/codexLayout.ts`, `src/main/archive/index/codexRollout.ts`, `src/main/archive/codexReplay.ts`; see the spec's frontmatter |
| now | [78 Codex links and nested sessions](78-codex-links.md) | 77; released (decisions 818-827); last spec of the Codex series | 78a then 78b: `src/main/sessions/codex/linkTools.ts`, the start card; see the spec's frontmatter |
| now | [79 Codex Markdown Export](79-codex-export.md) | 78; released (decisions 829-832); follow-up of 77b P-g | 79: `src/main/archive/export.ts`; see the spec's frontmatter |
| now | [80 Copilot history and archive](80-copilot-archive.md) | 74; not approved yet; sixth spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 6) | 80a then 80b: `src/main/archive/copy/copilotLayout.ts`, `src/main/archive/index/copilotEvents.ts`, `src/main/archive/copilotReplay.ts`; see the spec's frontmatter |
| now | [81 Copilot usage and right panel](81-copilot-usage.md) | 74; not approved yet (P1-P12 under waldo's standing instruction of 2026-11-17); fifth spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 5); M1 by waldo after 81b | 81a then 81b: `src/main/sessions/copilot/{usage,panel}.ts`, `src/renderer/src/panel/overview/CopilotOverview.tsx`; see the spec's frontmatter |
| now | [82 Copilot setup: MCP servers, instructions, skills and the / menu](82-copilot-setup.md) | 74; not released (P1-P17 accepted under waldo's standing instruction of 2026-11-17); fifth spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 4); M1a probe run and M1b by waldo | 82a, 82b, 82c in order: `scripts/probe-copilot-setup.ts`, `src/main/sessions/copilot/{setup,mcpTranslate,skills}.ts`, `src/renderer/src/chat/copilot/copilotSkillsMenu.ts`; see the spec's frontmatter for one-concern edits |
| now | [83 Copilot links and nested sessions](83-copilot-links.md) | 74, 80; not approved yet; seventh spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 7) | 83a then 83b: `src/main/sessions/copilot/linkTools.ts`, the `CopilotStartSession` card; see the spec's frontmatter |
| now | [84 Copilot handover between Copilot accounts](84-copilot-handover.md) | 74, 80; not approved yet; last spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 8) | 84a then 84b: `src/main/handover/copilot.ts`, `scripts/probe-copilot-handover.ts`; see the spec's frontmatter |
| now | [85 Copilot pictures](85-copilot-pictures.md) | 74, 80; not approved yet; the Copilot counterpart of 75 and of 79's picture line (80 already exports Copilot sessions) | 85a then 85b: `src/main/sessions/copilot/pictures.ts`, `src/renderer/src/chat/copilot/copilotPicture.ts`; see the spec's frontmatter |
| done | [86 Agent CLI bump pipeline](86-agent-cli-bump.md) | nothing open; released (decisions 964-983); M1 by waldo after 86b | 86a then 86b: `scripts/{bump-agents,agents-pr}.mjs`, `.github/actions/ci-checks/action.yml`, `.github/workflows/agents-bump.yml`; see the spec's frontmatter for one-concern edits |
| done | [87 Bump PR polish](87-bump-pr-polish.md) | 86; released (decisions 988-992) | 87: edits `scripts/bump-agents.mjs`, `.github/workflows/agents-bump.yml` and their tests; see the spec's frontmatter |
| queued | [88 Scheduled prompts](88-scheduled-prompts.md) | 62; released (decisions 993-1027); M1 by waldo after 88c | 88a, 88b, 88c in order: `src/main/schedules/**`, migration 13, `src/main/ipc/schedules.ts`, `src/renderer/src/schedules/**`; see the spec's frontmatter for one-concern edits |
| queued | [89 Reveal and VS Code in the space menu](89-space-menu-reveal-vscode.md) | 47, 54; released (decisions 1032-1039) | `src/main/files/spaceFolder.ts`, `src/renderer/src/spaces/FolderActionItem.tsx`, `tests/{spaceFolderActions,spacesFolderActionItem}.test.ts`; see the spec's frontmatter for one-concern edits |
| queued | [90 Remove and trash hidden spaces](90-remove-and-trash-spaces.md) | 30, 57, 88; released (decisions 1040-1056); never in parallel with 89 | 90a main (`src/main/spaces/{deleteSpace,deleteGuard,gitCheck}.ts`, migration 14), then 90b renderer (`src/renderer/src/spaces/{HiddenSpaceRow.tsx,deleteModel.ts}`); see the spec's frontmatter |
| queued | [91 Chat folders and file links in the Files panel](91-chat-folders-in-files.md) | 17, 47; released (decisions 1057-1069) | 91a then 91b: `src/renderer/src/panel/files/chatRoots.ts`, `src/renderer/src/chat/docLink.ts`, `tests/{filesChatFolders,panelChatRoots}.test.ts`; see the spec's frontmatter for one-concern edits |
| queued | [92 Blue dot for unread finished sessions](92-unread-blue-dot.md) | nothing open; released (decisions 1070-1075) | `tests/unreadBadge.test.ts`; edits `overview/sessionTree.ts` and the 7 `statusBadge` call sites; renderer only |
| queued | [93 Icon buttons for hidden spaces and the right panel](93-icon-buttons.md) | nothing open; released (decisions 1076-1088) | 93a owns `src/renderer/src/icons/*`, `tests/uiIcon.test.ts`, `tests/hiddenSpaceRowIcons.test.ts`; 93b owns `panel/files/PreviewHead.tsx`, `tests/panelIcons.test.ts`; renderer only, 93b after 93a |

Shared files any slice may touch, each with a one-line rule so parallel merges stay trivial:

- `src/shared/contracts.ts`: add only. Never rename or remove a field, type or method.
- `src/main/ipc/index.ts`: replace your slice's comment line with the call. Keep the order.
- `src/renderer/src/App.tsx`: slice 05 owns it. Slices 07, 08, 11, 12 add one import and one element each.
- `docs/slices/STATUS.md`: your slice's row only.
- `DECISIONS.md`: append only, numbered, dated.
- `docs/SDK-FACTS.md`: append a verified fact; never change an existing line without re-verifying it.

A new slice takes its number from `node scripts/slice-queue.mjs reserve "<title>"` (decision 118), never from looking at this folder: sessions
that spec at the same time would pick the same one. `validate` fails on a number, part or `STATUS.md` id used twice.

## Foundations already in place

| Piece | Where | Use it for |
|---|---|---|
| Types for everything | `src/shared/contracts.ts` | `Profile`, `SessionSummary`, `ChatEvent`, `PermissionRequest`, `ClaunesApi`, `ClaunesEvents` |
| Session state machine | `src/shared/sessionState.ts` | `transition(status, event)`, `needsMe()` |
| Env builder | `src/main/profiles/env.ts` | `buildSessionEnv()`, `assertScrubbed()`, `sessionSettingsOverride()` |
| Paths | `src/main/platform/paths.ts` | all paths under `~/.claunes`; `CLAUNES_HOME` overrides it |
| CLI runner | `src/main/platform/cli.ts` | `cliRunner.run(args, env)` and `.start()` for the bundled `claude` |
| Logger | `src/main/platform/log.ts` | `log(level, scope, message, data)`; never log content |
| IPC | `src/main/ipc/registry.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `src/renderer/src/lib/api.ts` | `registerGroup('profiles', {...})`; renderer calls `api.profiles.list()` |
| SDK seam and fake | `src/main/sessions/sdkClient.ts`, `tests/fakes/fakeSdk.ts` | the session manager takes an `SdkClient`; tests drive a `FakeRun` |
| Smoke | `scripts/smoke.sh` | builds, launches with a debug port, prints window text |

## Rules that apply to every slice

1. Tests first (Red), then the implementation (Green), then at least one mutation that proves a test catches it.
2. Tests use only temp dirs (`CLAUNES_HOME` set to one), the fake SDK, and fixture config dirs. No test reads `~/.claude`.
3. Manual checks run the built app with `CLAUNES_HOME` set to a scratch folder, and `Test-*` profiles only.
4. A decision not covered by `DECISIONS.md`: stop, report the question with options and your recommendation in the
   final message, and do not guess. Every unknown SDK behaviour: probe it with a script under `scripts/`, record the
   result in `docs/SDK-FACTS.md`.
5. Done means: `npm test`, `npm run typecheck`, `npm run build` pass; the smoke check in the spec passed; README and
   `STATUS.md` updated; committed on main (decision 43) with the slice number in the commit title.

## Frontmatter and the dev loop

Decisions 108-111. Every open spec starts with a frontmatter block (`slice`, `title`, `parts`, `depends`, `notWith`, `owns.<part>`, `edits.<part>`; the
grammar is a comment in `TEMPLATE.md`). The state of a part is only in `STATUS.md`, one row per part id (`17a`, `17b`, ...; a one-part slice may use the
slice number). `node scripts/slice-queue.mjs validate` checks all of it; `next [--parallel N]` prints which parts can start now (dependencies done, no
overlap in owned or edited files with a running part, shared files exempt, no `notWith` clash). `/dev-loop [parallel N] [dry]` (skill `dev-loop`) runs
those parts through coder, reviewer and landing, at most 4 in parallel, two FIX rounds per part, one landing at a time. A spec whose values the loop cannot
read stays out of the queue; `tests/sliceSpecs.test.ts` fails when a spec with an open row has no frontmatter.
