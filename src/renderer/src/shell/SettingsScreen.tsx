import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../shared/contracts'
import type { CheckResult, Diagnostics } from '../../../shared/diagnostics'
import { api } from '../lib/api'
import { isWindowsRenderer } from '../lib/platformKeys'
import { AssistantCard } from '../assistant/AssistantCard'
import { OperatorLimitsCard } from '../operators/reach/OperatorLimitsCard'
import { RemovedOperatorsCard } from '../operators/RemovedOperatorsCard'
import { RemoteAccessCard } from '../remote/RemoteAccessCard'
import { RemoteHostsCard } from '../remote/RemoteHostsCard'
import { SeasonalCard } from '../seasonal/SeasonalCard'
import { ThemeCard } from '../theme/ThemeCard'
import { UpdatesCard } from '../updates/UpdatesCard'
import { AccountsCard, ProfilesCard } from './SettingsAccountsCards'
import { useShell } from './ShellProvider'

function Row({ label, result }: { label: string; result: CheckResult }): React.JSX.Element {
  return (
    <li className={result.ok ? 'diag-row ok' : 'diag-row failed'}>
      <span>{label}</span>
      <code>{result.detail}</code>
    </li>
  )
}

/** Slice 27 (decision 104): the app-wide usage meter switch. Disabled until main answered; follows `settings:changed`. */
function UsageMeterCard(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const off = api.on('settings:changed', (next) => setSettings(next))
    void api.settings
      .get()
      .then((next) => {
        if (current) setSettings((now) => now ?? next)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
    }
  }, [])
  const change = (usageMeter: boolean): void => {
    setError(null)
    api.settings.update({ usageMeter }).then(setSettings, (e: unknown) =>
      setError(`Could not save the setting: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)}`)
    )
  }
  return (
    <section className="card" aria-label="Usage meter">
      <div className="card-head">
        <div>
          <h3>Usage meter</h3>
          <p className="muted small">Shows the 5-hour, weekly and per-model limits of the session&apos;s account in the right panel. Off: no usage section and no usage requests.</p>
        </div>
      </div>
      <label>
        <input type="checkbox" disabled={settings === null} checked={settings?.usageMeter ?? true} onChange={(e) => change(e.target.checked)} /> Show the usage meter
      </label>
      {error && <p className="muted small">{error}</p>}
    </section>
  )
}

/** Slice 46: the app-wide keep-awake switch. Same structure as UsageMeterCard. */
export function KeepAwakeCard(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const off = api.on('settings:changed', (next) => setSettings(next))
    void api.settings
      .get()
      .then((next) => {
        if (current) setSettings((now) => now ?? next)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
    }
  }, [])
  const change = (keepAwake: boolean): void => {
    setError(null)
    api.settings.update({ keepAwake }).then(setSettings, (e: unknown) =>
      setError(`Could not save the setting: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)}`)
    )
  }
  const pc = isWindowsRenderer()
  const device = pc ? 'PC' : 'Mac'
  return (
    <section className="card" aria-label={`Keep ${device} awake`} title={pc ? `Keep ${device} awake` : undefined}>
      <div className="card-head">
        <div>
          <h3>{`Keep ${device} awake`}</h3>
          <p className="muted small">
            {`Keeps this ${device} from going to sleep while a session or subagent is working, so the work finishes. It may sleep again 30 seconds after everything is done or waiting for you. The screen still turns off as usual, and closing the lid can still put the ${device} to sleep.`}
          </p>
        </div>
      </div>
      <label>
        <input type="checkbox" disabled={settings === null} checked={settings?.keepAwake ?? true} onChange={(e) => change(e.target.checked)} /> {`Keep this ${device} awake while sessions work`}
      </label>
      {error && <p className="muted small">{error}</p>}
    </section>
  )
}

/** Slice 150 (P8): the app-wide switch for the grey next-message suggestion. Same structure as KeepAwakeCard. */
export function MessageSuggestionsCard(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const off = api.on('settings:changed', (next) => setSettings(next))
    void api.settings
      .get()
      .then((next) => {
        if (current) setSettings((now) => now ?? next)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
    }
  }, [])
  const change = (promptSuggestions: boolean): void => {
    setError(null)
    api.settings.update({ promptSuggestions }).then(setSettings, (e: unknown) =>
      setError(`Could not save the setting: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)}`)
    )
  }
  return (
    <section className="card" aria-label="Message suggestions">
      <div className="card-head">
        <div>
          <h3>Message suggestions</h3>
          <p className="muted small">After Claude answers, shows a likely next message in grey in the message box. Tab puts it in the box. Claude sessions only; uses a little of your plan.</p>
        </div>
      </div>
      <label>
        <input type="checkbox" disabled={settings === null} checked={settings?.promptSuggestions ?? true} onChange={(e) => change(e.target.checked)} /> Suggest my next message
      </label>
      {error && <p className="muted small">{error}</p>}
    </section>
  )
}

/** Diagnostics from phase 0 and the app version. Slice 12 adds model defaults here. */
export function SettingsScreen(): React.JSX.Element {
  const { select } = useShell()
  const [diagnostics, setDiagnostics] = useState<Diagnostics>()
  useEffect(() => {
    void api.diagnostics.get().then(setDiagnostics)
  }, [])
  return (
    <div className="screen">
      <header className="screen-head">
        <div className="screen-title">
          <h1>Settings</h1>
          <p className="muted">{diagnostics ? `Dozer ${diagnostics.appVersion}, Electron ${diagnostics.electron}` : 'Checking…'}</p>
        </div>
      </header>
      <ProfilesCard />
      <AccountsCard />
      <ThemeCard />
      <SeasonalCard />
      <section className="card" aria-label="Diagnostics">
        <div className="card-head">
          <h3>Diagnostics</h3>
        </div>
        {diagnostics ? (
          <ul className="diag">
            <Row label="Search database" result={diagnostics.sqlite} />
            <Row label="Claude Code binary" result={diagnostics.claudeBinary} />
          </ul>
        ) : (
          <p className="muted">Checking…</p>
        )}
      </section>
      <UsageMeterCard />
      <KeepAwakeCard />
      <MessageSuggestionsCard />
      <AssistantCard />
      <OperatorLimitsCard />
      <RemovedOperatorsCard />
      <RemoteAccessCard />
      <RemoteHostsCard />
      <UpdatesCard />
      <section className="card" aria-label="Chat fixture">
        <div className="card-head">
          <div>
            <h3>Chat fixture</h3>
            <p className="muted small">The chat pane on a canned conversation, to look at it without a session.</p>
          </div>
          <button className="button" onClick={() => select({ kind: 'fixture' })}>
            Open
          </button>
        </div>
      </section>
    </div>
  )
}
