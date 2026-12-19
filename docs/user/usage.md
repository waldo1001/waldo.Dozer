# Usage

The usage meter shows how much of your plan an account has used, so a limit never surprises you.

## What it is

Every Claude subscription has limits: a 5-hour window, a weekly window and sometimes one per model. Dozer shows them for the account of the session in view, in the **Usage** block at the bottom of the right panel. Each limit is a small ring: the short label inside (`5h`, `7d` or the model name), the percentage and the time to reset below it (for example `4h 48m`). The ring takes the accent color of your theme, turns amber from 70 % and red from 90 %. Hover a ring for `Almost out`, `Limit reached` and the reset date.

The account and profile screens have a **Usage** card with the same rows. It also works when no session runs: Dozer asks when you open the screen.

A Codex account on the Go plan shows one **Monthly** window, and a GitHub Copilot account shows one row **Premium requests**, with the percentage used (and a reset date when GitHub gives a real one).

## How to use it

1. Open the right panel with `⌘\` (`Ctrl+\` on Windows) or the panel button (the window icon at the right of the header), and look at **Usage** at the bottom. Click its heading to fold it.
2. When the panel is out of sight, a dot on the panel button warns from 70 %.
3. Open an account or a profile from **Settings** and look at the **Usage** card. **Refresh** asks again. `Updated 14:32` says when the figures came in; `Refresh failed.` keeps the old rows.
4. To turn the meter off, open **Settings**, find the **Usage meter** card and untick **Show the usage meter**. Off means no usage section and no usage requests.
5. When a session runs out, it is marked in **Needs me** and offers **Continue on another account…** (see that page).

## Limits

- Dozer asks for usage at most once per account per minute.
- There is no meter for an account that logs in with an API key, and the right panel shows none until Dozer has the figures of the account. After a session has run, the last figures stay in view.
- A signed-out account or an account with the meter off has no **Usage** card.
- The **Usage meter** setting is for the whole app, not per account.

## Tips

### Spread work over two accounts

1. Look at the rings of both accounts: open each account screen from **Settings**.
2. Start the next big task on the account with the lowest percentage: press `⌘N` (`Ctrl+N` on Windows) and pick its profile.
3. When a rate limit still hits, use **Continue on another account…** on the session that stopped.

### Know when the week is nearly gone

Watch the `7d` ring. When it is amber, plan lighter work: pick **Plan** in the mode menu and ask Claude for a plan first, so you decide what is worth doing. Paste:

```
Give me a plan of at most ten steps for this task, and tell me which steps are the most expensive. Do not start yet.
```
