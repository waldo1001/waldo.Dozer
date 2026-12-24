import { useCallback, useEffect, useRef, useState } from 'react'
import { isChatPath } from '../../../shared/chat'
import type { PathRef } from '../../../shared/chatPaths'
import type { Account, PermissionAnswer, Profile, SessionSummary, TerminalRunResult } from '../../../shared/contracts'
import { ChatPane } from '../chat/ChatPane'
import { reduceEvents } from '../chat/model'
import { findToolPath, type ToolJump } from '../chat/toolJump'
import { useAccountUsage } from '../chat/useAccountUsage'
import { useSessionEvents } from '../chat/useSessionEvents'
import { inlineProvider, inlineProviderTag } from '../remote/inlineModel'
import { codexModeMenu } from '../chat/codex/codexModes'
import { EffortPicker } from '../chat/codex/EffortPicker'
import { copilotModeMenu } from '../chat/copilot/copilotModes'
import { ModelPicker } from '../chat/pickers/ModelPicker'
import { ModePicker } from '../chat/pickers/ModePicker'
import { useModels } from '../chat/pickers/useModels'
import { HandoverDialog } from '../handover/HandoverDialog'
import { bannerText, handoverButtonState, handoverShown, successorOf } from '../handover/model'
import { api } from '../lib/api'
import { FilesTab } from '../panel/files/FilesTab'
import { OverviewTab } from '../panel/overview/OverviewTab'
import { TasksSection } from '../panel/overview/Tasks'
import { panelTabsFor } from '../browser/browserModel'
import { BrowserTab } from '../browser/BrowserTab'
import { useBrowserActivity } from '../browser/useBrowser'
import { RightPanel, usePanel } from '../panel/RightPanel'
import { draftStore } from '../chat/drafts'
import { operatorOfPath } from '../../../shared/operators'
import { useOperators } from '../operators/useOperators'
import { operatorScheduleEntries } from '../operators/reach/model'
import { scheduledOf } from '../schedules/model'
import { needsAttention, prefillDraft, scheduleCount, spaceEntries } from '../schedules/panelModel'
import { SchedulesTab } from '../schedules/SchedulesTab'
import { useSchedules } from '../schedules/useSchedules'
import { narrowNoticeText, noticeText } from '../terminal/notice'
import { RUN_READY_NOTICE } from '../terminal/runOutputDraft'
import { TerminalView } from '../terminal/TerminalView'
import { accountOfSummary } from '../accounts/labels'
import { isCodexAccount, isCopilotAccount, isLocalAccount } from '../../../shared/provider'
import { UsagePanelButton } from '../usage/UsagePanelButton'
import { UsageSection } from '../usage/UsageSection'
import { figures } from '../usage/usageModel'
import { ASSISTANT_PLACEHOLDER, ASSISTANT_READ_ONLY, assistantSub } from '../assistant/model'
import { useRemote } from '../remote/useRemote'
import { DoneIconButton, HandoverIconButton } from './HeaderIconButtons'
import { useOverview } from './OverviewProvider'
import { projectName, statusBadge } from './sessionTree'

export interface SessionViewProps {
  summary: SessionSummary
  profile: Profile | undefined
  /** The account the session runs under (decision 62), shown next to the profile. */
  account: Account | undefined
  /** Slice 21b (B10): false in the unfocused pane of a split, so only one composer and one panel own Cmd+Shift+A, Cmd+\ and autofocus. */
  shortcutsActive?: boolean
  /** Slice 21b (B4): a failure the workspace could not show itself (Mark done from the tab strip), shown in this view's `.sv-error`. */
  externalError?: string | null
  onDismissExternalError?: () => void
  /**
   * Slice 128b (decisions 1502, 1506, 1510): set by `SingleSession` for a session open inline. `badge` is the header badge; `offlineReason` is the tooltip
   * (`Not connected to <name>.`) while the Mac is not connected, null while it is; `hostId` is where the log is taken again after a reconnect.
   * The session's profile and account belong to the other Mac, so the header leaves them out, and its Browser tab is off (decision 1504).
   */
  inline?: { hostId: string | null; name: string; badge: React.ReactNode; offlineReason: string | null }
}

const DONE_FROM: ReadonlySet<SessionSummary['status']> = new Set(['idle', 'error', 'interrupted'])

/** Chat feed of one session: the log from `sessions.events` plus live `session:event`s (slice 08, behaviours 2 and 4). */
export function SessionView({ summary, profile, account, shortcutsActive = true, externalError = null, onDismissExternalError, inline }: SessionViewProps): React.JSX.Element {
  const id = summary.id
  const events = useSessionEvents(id, inline ? { hostId: inline.hostId } : undefined)
  const offline = inline?.offlineReason ?? null
  const { status: remote } = useRemote()
  // Slice 152e (E6): the Assistant of another Mac is read-only here; the chat pane gets the reason through the OfflineContext of ChatPane.
  const assistant = summary.assistant === true
  const assistantReadOnly = assistant && remote.showsHost
  const [error, setError] = useState<string | null>(null)
  const [handoverOpen, setHandoverOpen] = useState(false)
  // Slice 24b: the Terminal tab's notice line (a Run that did not go through), and the panel frame.
  const [terminalNotice, setTerminalNotice] = useState<string | null>(null)
  // Slice 17b: a path clicked in the chat, for the Files tab (`seq` makes the same path open again).
  const [filesTarget, setFilesTarget] = useState<{ ref: PathRef; seq: number } | null>(null)
  const filesSeq = useRef(0)
  const viewRef = useRef<HTMLDivElement>(null)
  const { summaries, profiles, accounts, authByAccount, spaces, selectSession, chatFolder } = useOverview()
  // Slice 45b (B15): a plain chat has a panel (Context, Connectors, usage) but no shell, no files and no Run.
  // A session of another Mac: its chat folder is that Mac's, so a chat is told by having no profile (the in-memory form of "no profile").
  const isChat = inline ? summary.profileId === '' : isChatPath(summary.projectPath, chatFolder)
  // Slice 68c (B12): a Codex session or chat shows Codex's own model, Effort and mode menus; Claude-only parts (Tasks, handover) stay away; the `/` menu lists Codex's skills (slice 73b).
  // 128b (FIX 2): a session of another Mac has no account here; the agent is read from its summary.
  const codex = inline ? inlineProvider(summary) === 'codex' : isCodexAccount(account)
  // Slice 74c (B12): a Copilot session or chat: its own model menu with cost words, Effort, and (sessions only) its four modes; no Tasks; its handover button is back in slice 84b; the `/` menu is on for a session (slice 82c).
  const copilot = inline ? inlineProvider(summary) === 'copilot' : isCopilotAccount(account)
  const providerName = copilot ? 'Copilot' : codex ? 'Codex' : 'Claude'
  // Slice 186c: a local model account runs only its one model: no Default entry in the menu, and the row of another Mac's session carries the tag Local.
  const localModel = inline ? summary.provider === 'local' : isLocalAccount(account)
  const inlineTag = inline ? inlineProviderTag(summary) : null
  // Slice 210b (B8): a session in an operator's folder is a conversation of that operator; the Files and Terminal bodies follow its `showFiles` (P7).
  const { operators } = useOperators()
  const operator = inline === undefined && !isChat ? operatorOfPath(operators, summary.projectPath) : undefined
  // Decisions 93, 94: only a live Dozer session has a shell (main refuses the others, B2.2). A chat has none (P24).
  const hasTerminal = summary.origin === 'dozer' && summary.status !== 'done' && !isChat && (operator === undefined || operator.showFiles)
  const hasPanel = summary.origin === 'dozer' && summary.status !== 'done'
  const panel = usePanel(viewRef, hasPanel, shortcutsActive)
  // Slice 112b (B7.1, B7.8): the Browser tab is offered to Claude sessions whose profile has it on and to Claude chats; its dot and the auto-open follow `browser:activity`.
  const tabs = panelTabsFor({ chat: isChat, claude: !codex && !copilot, terminal: hasTerminal, browserEnabled: inline === undefined && profile?.browserMode !== 'no', schedules: !isChat && inline === undefined, operator: operator === undefined ? undefined : { showFiles: operator.showFiles } })
  // Slice 209 (B5.5, B6): the Schedules tab: the entries of this session's space feed the tab label and dot; `New schedule` writes the prefix into the message box.
  const { schedules: allSchedules } = useSchedules()
  // Slice 212b (B9.3): in a conversation of an operator the tab shows the operator's schedules across its spaces.
  const scheduleEntries = operator !== undefined ? operatorScheduleEntries(scheduledOf(allSchedules, summaries), operator, operators) : spaceEntries(scheduledOf(allSchedules, summaries), summary.projectPath)
  const [focusSignal, setFocusSignal] = useState(0)
  const newSchedule = (): void => {
    draftStore.setText(id, prefillDraft(draftStore.get(id).text))
    setFocusSignal((n) => n + 1)
  }
  const browserShown = tabs.includes('browser') && panel.state.tab === 'browser'
  const browserDot = useBrowserActivity(id, browserShown && panel.visible, panel.openBrowser)
  // Slice 12: the SDK's own model list shows up after the first turn, so reload it when the turn count changes. A chat asks for its account's list (P13).
  // 128b (FIX 3): the other Mac's profile and account are not asked of the side this window shows; no method that takes a session id lists models or usage.
  const models = useModels(summary.profileId, summary.turns, isChat ? (summary.accountId ?? null) : null, inline !== undefined)
  // Slices 27, 33: the account's plan limits, shown in the panel whenever the figures are known (P5).
  const usage = figures(useAccountUsage(inline ? null : (summary.accountId ?? null)))

  // Slice 94b, B5: the output of a Run in this session is in the composer; nothing is shown while the command runs.
  useEffect(
    () =>
      api.on('terminal:runOutput', ({ sessionId }) => {
        if (sessionId === id) setTerminalNotice(RUN_READY_NOTICE)
      }),
    [id]
  )

  // Behaviour 2: opening marks read. What is on screen is reported by the workspace (slice 21b, B9), not by each view.
  useEffect(() => {
    void api.sessions.markRead(id)
  }, [id])
  useEffect(() => {
    if (summary.unread) void api.sessions.markRead(id)
  }, [id, summary.unread])

  const report = (e: unknown): void => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
  // Slice 24b, B9.2: open the panel on Terminal, then run. A result that did not go through is the notice line; with the panel hidden
  // by the narrow rule it is the error line instead.
  const { openTerminal, visibleIfOpened } = panel
  const runScript = useCallback(
    async (text: string): Promise<TerminalRunResult> => {
      setTerminalNotice(null)
      openTerminal()
      const shown = visibleIfOpened()
      try {
        const result = await api.terminal.run(id, text)
        setTerminalNotice(noticeText(result))
        if (!shown) setError(narrowNoticeText(result))
        return result
      } catch (e) {
        const failure = e instanceof Error ? e : new Error(String(e))
        setTerminalNotice(noticeText(failure))
        if (!shown) setError(narrowNoticeText(failure))
        throw failure
      }
    },
    [id, openTerminal, visibleIfOpened]
  )
  // Slice 96, B6.3: the Sign in button of a Connectors row types `claude` into the shell (main fixes the command, no capture, no composer draft).
  // A result that did not go through is the notice line; with the panel hidden by the narrow rule it is the error line instead. Never rethrows.
  const signIn = useCallback((): void => {
    setTerminalNotice(null)
    openTerminal()
    const shown = visibleIfOpened()
    const show = (outcome: TerminalRunResult | Error): void => {
      setTerminalNotice(noticeText(outcome))
      if (!shown) setError(narrowNoticeText(outcome))
    }
    api.terminal
      .signIn(id)
      .then(show)
      .catch((e: unknown) => show(e instanceof Error ? e : new Error(String(e))))
  }, [id, openTerminal, visibleIfOpened])
  // Slice 17b, P20: a click on a path opens the panel on Files; in a pane too narrow for it the click still registers and the error line says why.
  const { openFiles } = panel
  const openPath = useCallback(
    (ref: PathRef): void => {
      openFiles()
      setFilesTarget({ ref, seq: ++filesSeq.current })
      if (!visibleIfOpened()) setError('Widen the window to see the panel.')
    },
    [openFiles, visibleIfOpened]
  )
  useEffect(() => setFilesTarget(null), [id])
  // Slice 17c, T12: a click on a task row asks the chat of this pane to show that tool card. The path is computed from the log at click time only.
  const [toolJump, setToolJump] = useState<ToolJump | null>(null)
  const jumpSeq = useRef(0)
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const eventsRef = useRef(events)
  eventsRef.current = events
  const jumpToTool = useCallback((toolUseId: string): boolean => {
    const path = findToolPath(reduceEvents(eventsRef.current).items, toolUseId)
    if (path === null) return false
    const seq = ++jumpSeq.current
    const clear = (): void => setToolJump((current) => (current?.seq === seq ? null : current))
    setToolJump({ path, seq, onArrived: clear })
    clearTimeout(jumpTimer.current)
    jumpTimer.current = setTimeout(clear, 2000) // in case the target never mounts
    return true
  }, [])
  useEffect(() => {
    setToolJump(null)
    return () => clearTimeout(jumpTimer.current)
  }, [id])
  const dropFilesTarget = useCallback(() => setFilesTarget(null), [])
  const canDone = DONE_FROM.has(summary.status)
  const emptySession = summary.started === false // decision 76: created empty, nothing sent yet
  // Decision 90 (slice 22b): continue on another account; links both ways; the banner while out of usage.
  const handover = handoverButtonState(summary, isChat)
  const showHandover = inline === undefined && handoverShown(summary, account) // a session of another Mac continues there, not here (128b); 45c: a chat continues on another account too; a Codex session cannot (slice 68a, B9.4); a Copilot one does again (slice 84b)
  const origin = summary.continuedFromId ? summaries.find((s) => s.id === summary.continuedFromId) : undefined
  const successor = successorOf(summaries, id)
  const successorAccount = successor ? accountOfSummary(successor, profiles, accounts) : undefined
  const spacePin = spaces.find((sp) => sp.path === summary.projectPath)?.defaultProfileId ?? null

  return (
    <div className="session-view" ref={viewRef}>
      <header className="sv-header">
        <span className="tr-dot" style={{ background: profile?.color ?? '#8a8780' }} aria-hidden />
        <div className="sv-heading">
          <div className="sv-title">
            {statusBadge(summary.status, summary.unread, summary.runningTasks)} {summary.title || 'Untitled'}
            {inline?.badge}
          </div>
          <div className="sv-sub">
            {inline ? (
              <>
                <span title={summary.projectPath}>{projectName(summary.projectPath)}</span>
                {inlineTag ? <span className="muted small provider-tag">{inlineTag}</span> : null}
              </>
            ) : isChat ? (
              <span title="Account">{assistant ? assistantSub(account?.label ?? 'Unknown account') : `${account?.label ?? 'Unknown account'} · Chat`}</span>
            ) : (
              <>
                <span className="sv-chip" title="Profile">
                  {profile?.name ?? 'Unknown profile'}
                </span>{' '}
                {operator !== undefined ? (
                  <>
                    · <span title="Operator">{operator.name}</span>
                  </>
                ) : (
                  <>
                    · <span title="Account">{account?.label ?? 'Unknown account'}</span> · <span title={summary.projectPath}>{projectName(summary.projectPath)}</span>
                  </>
                )}
              </>
            )}
            {summary.continuedFromId && (
              <>
                {' '}
                · Continued from{' '}
                <button className="sv-link" onClick={() => selectSession(summary.continuedFromId as string)}>
                  “{origin?.title ?? 'Unknown session'}”
                </button>
              </>
            )}
            {successor && (
              <>
                {' '}
                ·{' '}
                <button className="sv-link" onClick={() => selectSession(successor.id)}>
                  Continued on {successorAccount?.label ?? 'another account'} →
                </button>
              </>
            )}
          </div>
          <div className="sv-pickers" title={offline ?? undefined}>
            {!isChat && (copilot ? (summary.copilotMode ?? 'ask') === 'plan' : codex ? (summary.codexMode ?? 'workspace') === 'plan' : summary.permissionMode === 'plan') && <span className="plan-chip">Plan</span>}
            {inline ? (
              <span title={`Models are listed on ${inline.name}; the model shown is the one the session uses.`}>
                <ModelPicker list={models} value={summary.model} defaultHint={copilot ? "Copilot's own default model" : codex ? "Codex's own default model" : undefined} hideDefault={localModel} disabled onChange={() => undefined} />
              </span>
            ) : (
              <ModelPicker
                list={models}
                value={summary.model}
                defaultHint={copilot ? "Copilot's own default model" : codex ? "Codex's own default model" : undefined}
                hideDefault={localModel}
                disabled={offline !== null}
                onChange={(model) => void api.sessions.setModel(id, model).catch(report)}
              />
            )}
            {(codex || copilot) && <EffortPicker list={models} model={summary.model} value={summary.effort ?? null} disabled={offline !== null} onChange={(effort) => void api.sessions.setEffort(id, effort).catch(report)} />}
            {!isChat &&
              (copilot ? (
                <ModePicker
                  mode={summary.copilotMode ?? 'ask'}
                  options={copilotModeMenu()}
                  label="Copilot mode"
                  disabled={offline !== null}
                  onChange={(mode) => void api.sessions.setCopilotMode(id, mode).catch(report)}
                />
              ) : codex ? (
                <ModePicker
                  mode={summary.codexMode ?? 'workspace'}
                  options={codexModeMenu()}
                  label="Codex mode"
                  disabled={offline !== null}
                  onChange={(mode) => void api.sessions.setCodexMode(id, mode).catch(report)}
                />
              ) : (
                <ModePicker mode={summary.permissionMode} disabled={offline !== null} onChange={(mode) => void api.sessions.setPermissionMode(id, mode).catch(report)} />
              ))}
          </div>
        </div>
        {showHandover && <HandoverIconButton enabled={handover.enabled} reason={handover.title} onClick={() => setHandoverOpen(true)} />}
        <DoneIconButton canDone={canDone} offline={offline} onClick={() => void api.sessions.markDone(id).catch(report)} />
        {hasPanel && (
          <UsagePanelButton usage={usage} pressed={panel.state.open} panelVisible={panel.visible} onToggle={panel.toggle} />
        )}
      </header>
      {summary.usageLimit && summary.status !== 'done' && (
        <div className="ho-banner" role="status">
          <span>{bannerText(summary.usageLimit, account?.label ?? 'Unknown account', new Date())}</span>
          {showHandover && (
            <button className="ov-button" disabled={!handover.enabled} title={handover.title} onClick={() => setHandoverOpen(true)}>
              Continue on another account…
            </button>
          )}
        </div>
      )}
      {(error ?? externalError) && (
        <div
          className="sv-error"
          role="alert"
          onClick={() => {
            setError(null)
            onDismissExternalError?.()
          }}
        >
          {error ?? externalError}
        </div>
      )}
      <div className="sv-body">
        <div className="sv-chat">
          <ChatPane
            key={id}
            draftKey={id}
            events={events}
            composerPlaceholder={assistant ? ASSISTANT_PLACEHOLDER : operator !== undefined && emptySession ? `Message ${operator.name}` : emptySession ? (isChat ? `Message ${providerName}` : `What should ${providerName} do?`) : undefined}
            slashMenu={!isChat}
            offlineReason={offline ?? (assistantReadOnly ? ASSISTANT_READ_ONLY : null)}
            codex={codex}
            agentName={providerName}
            autoFocusComposer={emptySession && shortcutsActive}
            composerFocusSignal={focusSignal}
            shortcutsActive={shortcutsActive}
            onSend={(text, attachments) => api.sessions.send(id, text, attachments)}
            onAnswer={(requestId, answer: PermissionAnswer) => void api.sessions.answer(id, requestId, answer).catch(report)}
            onStop={() => void api.sessions.stop(id).catch(report)}
            onRunScript={hasTerminal ? runScript : undefined}
            onOpenPath={hasTerminal ? openPath : undefined}
            toolJump={hasTerminal ? toolJump : null}
          />
        </div>
        {hasPanel && panel.visible && (
          <RightPanel
            controller={panel}
            tabs={tabs}
            browser={tabs.includes('browser') ? <BrowserTab key={id} sessionId={id} active={browserShown} panelVisible={panel.visible} /> : undefined}
            browserDot={browserDot}
            schedules={tabs.includes('schedules') ? <SchedulesTab projectPath={summary.projectPath} codex={codex} copilot={copilot} scheduledRun={Boolean(summary.scheduleId)} onNewSchedule={newSchedule} operator={operator} /> : undefined}
            schedulesCount={scheduleCount(scheduleEntries)}
            schedulesDot={needsAttention(scheduleEntries)}
            tasks={isChat || codex || copilot ? undefined : <TasksSection sessionId={id} onJumpToTool={jumpToTool} />}
            usage={<UsageSection usage={usage} accountLabel={account?.label ?? 'Unknown account'} />}
            overview={
              <OverviewTab
                sessionId={id}
                projectPath={summary.projectPath}
                profileName={profile?.name ?? 'Unknown profile'}
                accountLabel={account?.label ?? 'Unknown account'}
                accountEmail={account?.lastAccountEmail ?? null}
                accountConfigDir={account?.configDir ?? null}
                chat={isChat}
                codex={codex}
                codexModel={summary.model}
                codexEffort={summary.effort ?? null}
                codexMode={summary.codexMode ?? null}
                copilot={copilot}
                copilotModel={summary.model}
                copilotEffort={summary.effort ?? null}
                copilotMode={summary.copilotMode ?? null}
                onSignIn={hasTerminal && !codex && !copilot ? signIn : undefined}
              />
            }
            files={hasTerminal ? <FilesTab key={id} sessionId={id} projectPath={summary.projectPath} active={panel.state.tab === 'files'} target={filesTarget} onTargetHandled={dropFilesTarget} /> : undefined}
            terminal={
              hasTerminal ? (
                <TerminalView
                  key={id}
                  sessionId={id}
                  folderName={projectName(summary.projectPath)}
                  folderPath={summary.projectPath}
                  notice={terminalNotice}
                  onDismissNotice={() => setTerminalNotice(null)}
                />
              ) : undefined
            }
          />
        )}
      </div>
      {handoverOpen && (
        <HandoverDialog
          summary={summary}
          profiles={profiles}
          accounts={accounts}
          authByAccount={authByAccount}
          spacePin={spacePin}
          chat={isChat}
          copilot={copilot}
          onContinued={(next) => {
            setHandoverOpen(false)
            selectSession(next.id)
          }}
          onClose={() => setHandoverOpen(false)}
        />
      )}
    </div>
  )
}
