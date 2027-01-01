# Schedules

A schedule runs a prompt on a timing, as a new session each time, while Dozer is running.

## What it is

Tell a project session "run this every day at 8" and it proposes a schedule. This works in Claude, Codex and GitHub Copilot sessions. You allow it on a card (name, timing, mode, model, next run). From then on, every slot of the timing starts a **new** session on that profile and folder with the fixed prompt. The first message of a run links the previous run, so the new run can read what the last one found.

A run ends in one of two ways. The run calls `report_run`: with no news it closes by itself (no banner, not in **Needs me**). With news it finishes like any turn, with its one-line summary as the banner text and as `Scheduled · <summary>` in **Needs me**.

The **Scheduled** section of the sidebar sits after **Chats** and is hidden while there is nothing to show. It lists each schedule with a **Paused** pill or a `!` warning and, under it, its open runs. Schedules are grouped under the space (folder) they run in; a Claude worktree counts as its repo. A group starts folded and Dozer remembers the fold. Folded, it shows the number of open runs and a ! when one of its schedules has a warning. Selecting one of its runs elsewhere unfolds it. The caret left of a schedule's name also shows its closed runs. Runs never show in **Spaces** or in the tab strip.

The **Schedules** tab of the right panel shows the schedules of the space you are working in (see the page on the right panel).

A schedule can belong to an operator: ask the operator in a conversation to make it, and you allow it on a card. It then shows `By <operator>` on the **Schedules** tab of its space, a pill **by <operator>** in **Scheduled** and the line **Operator** on its screen, and on the operator's own screen under **Schedules**. See the page on operators.

Hover a run to see a check mark at its right: click it to mark that run **Done**. Hover the schedule's name to mark all its finished runs **Done** at once with the check mark there. A run that is still working cannot be marked done. A Done run goes to the closed runs under the caret; **Reopen** brings it back.

## How to use it

1. In a project session, ask for the schedule in plain words, and say what counts as news. The card shows the schedule; press the allow button.
2. Click the schedule in **Scheduled** to open its screen. It has:
   - **Name**, **Prompt**, **Timing** (a cron line, with a plain-English line and the next run), **Mode** and **Model**,
   - **Save**, **Pause** (or **Resume**), **Run now** and **Delete**. **Delete** asks first, and the runs stay in the **Archive**.
   - **Last runs**: the newest 20, each as `News`, `No change`, `Open`, `Closed`, `Skipped` or `Failed: <reason>`, with `(catch-up)` or `(run now)` where it applies.
3. Open a closed run from the list: a **Reopen** button puts it back to idle.
4. Right-click a run and choose **Copy link to session** to give it to another session.

Timing is a 5-field cron line in your local time. For example `0 8 * * *` is every day at 8:00, and `*/30 * * * *` is every 30 minutes.

### On Codex and Copilot

A Codex or Copilot session makes a schedule the same way, and each run is a new session of that kind on the same profile and folder. The **Mode** of such a schedule is the mode of that kind of session, and never **Plan**:

- Codex: **Edit in folder** or **Ask before every change**.
- Copilot: **Ask before changes**, **Accept edits** or **Autopilot**.

The card names the mode as `workspace` (**Edit in folder**), `readOnly` (**Ask before every change**), `ask` (**Ask before changes**), `acceptEdits` (**Accept edits**) or `autopilot` (**Autopilot**). It takes the mode of the session you asked from when it is one of these, and else `workspace` for Codex or `ask` for Copilot. You change the mode on the schedule's screen. A Codex session you reopened after Dozer or the session ended may not offer schedules: start a new session to make one.

## Limits

- A schedule runs at most every 30 minutes, and you can have at most 20.
- The **Mode** of a Claude schedule is one of `default`, `acceptEdits`, `auto` or `dontAsk`, as the list on its screen shows: never plan mode. The name is 1 to 60 characters and the prompt 1 to 20,000.
- Schedules run only while Dozer runs. After a closed laptop or a quit, missed slots give one catch-up run, two minutes after launch or wake.
- A slot is skipped, and recorded as `Skipped`, while the previous run is still busy.
- A run that cannot start (profile deleted, account needs login, folder gone) is recorded as `Failed`, shows a `!` on its row and one `<name> could not run` entry in **Needs me** until you open its screen.
- A scheduled run can start nested sessions, at most 5 working at once, start linked sessions in other spaces, and message other sessions. Turn on **Start and message sessions without asking** on the account, or each start and message waits for your card. A start on another account asks unless that account ticked the run's account under **From other accounts**.
- In dontAsk mode Claude Code refuses read-only shell commands that contain $, brackets, comments or several lines; write the prompt so the run uses simple commands, or use default mode.

## Tips

### A watch that only speaks when there is news

Ask a session in the project to create this schedule:

```
Create a schedule called "Build watch" that runs every weekday at 8:00. Each run: check whether the main branch's last CI run failed. If it did not fail, report no news and end. If it failed, report news with a one-line summary of the failing job.
```

Allow the card. A quiet run closes by itself and leaves no banner. A run with news shows `Scheduled · <summary>` in **Needs me**. Press **Run now** on the schedule to try it without waiting.

### A schedule that builds on its previous run

Each run's first message links the previous run, so the prompt can ask for a comparison:

```
Create a schedule called "Dependency drift" every Monday at 9:00. Each run: read the previous run linked in your first message, list the dependencies that are newer now than they were then, and report news only if a major version changed.
```

When you want to change a schedule later, ask the same session, or open the schedule and press **Save** after editing its **Prompt** or **Timing**. **Pause** keeps it but stops the runs until you press **Resume**.

### A daily sweep with one nested session per item

Ask a session in the project to create this schedule:

```
Create a schedule called "PR sweep" every day at 7:00. Each run: list the open pull requests with gh pr list. Start one nested session per pull request with the task to check whether it is valid and take the actions it can. Wait for each with wait_for_session, then report news with a one-line summary, or no news when there are no open pull requests.
```

The nested sessions show under the run in the Scheduled section. One that finishes stays quiet; the run's report sums them up. Marking the run Done also closes its finished nested sessions.
