import { useEffect, useMemo, useState } from 'react'
import type { Account, AccountPlugin, AvailablePlugin, McpServerOption, PluginOptionField } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { availableRows, blankMcpForm, clashNote, configureHint, groupAvailable, MCP_NAME_MAX, PLUGIN_WARNING, secretArgWarning, sourceProblem, toServerInput, validateMcpForm, type AvailableRow, type McpFormValues, type McpTransport } from './extensions'
import './extensions.css'

const TRANSPORTS: { value: McpTransport; label: string }[] = [
  { value: 'stdio', label: 'Command (stdio)' },
  { value: 'http', label: 'Web address (http)' },
  { value: 'sse', label: 'Web address (sse)' }
]

/**
 * "Add MCP server" (slice 19b). Values (environment variables, headers) are typed into password fields and are never shown again:
 * to change one, remove the server and add it again.
 */
export function AddMcpServerSheet({ account, existing, claudeServers, onClose, onAdded }: { account: Account; existing: McpServerOption[]; claudeServers: McpServerOption[]; onClose(): void; onAdded(list: McpServerOption[]): void }): React.JSX.Element {
  const [form, setForm] = useState<McpFormValues>(blankMcpForm)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const existingNames = existing.map((s) => s.name)
  const problems = validateMcpForm(form, existingNames)
  const set = (changes: Partial<McpFormValues>): void => setForm((current) => ({ ...current, ...changes }))
  const stdio = form.transport === 'stdio'
  const pairLabel = stdio ? 'Environment variables' : 'Headers'
  const note = clashNote(form.name, claudeServers.map((s) => s.name))
  const argWarning = stdio ? secretArgWarning(form.argsText.split('\n')) : null

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setTouched(true)
    if (Object.keys(problems).length > 0 || saving) return
    setSaving(true)
    setFailure(null)
    try {
      onAdded(await api.extensions.addMcpServer(account.id, toServerInput(form)))
    } catch (error) {
      setFailure(friendlyError(error))
      setSaving(false)
    }
  }

  const shown = (key: keyof typeof problems): React.JSX.Element | null => (touched && problems[key] ? <span className="field-error">{problems[key]}</span> : null)

  return (
    <Sheet title="Add MCP server" onClose={onClose}>
      <form className="form" onSubmit={(e) => void submit(e)} noValidate>
        <p className="muted small">
          For every profile on <strong>{account.label}</strong>, in new sessions. It is kept in a file only you can read, beside this account's folder, and given to a session in a file that is removed when the session ends.
        </p>
        <label className="field">
          <span className="label">Name</span>
          <input value={form.name} onChange={(e) => set({ name: e.target.value })} autoFocus placeholder="github" maxLength={MCP_NAME_MAX + 20} />
          {note ? <span className="hint">{note}</span> : null}
          {shown('name')}
        </label>
        <fieldset className="field" aria-label="Transport">
          <span className="label">Kind</span>
          <div className="segmented-choice">
            {TRANSPORTS.map((t) => (
              <label key={t.value}>
                <input type="radio" name="transport" checked={form.transport === t.value} onChange={() => set({ transport: t.value, pairs: [] })} /> {t.label}
              </label>
            ))}
          </div>
        </fieldset>
        {stdio ? (
          <>
            <label className="field">
              <span className="label">Command</span>
              <input value={form.command} onChange={(e) => set({ command: e.target.value })} placeholder="npx" spellCheck={false} />
              {shown('command')}
            </label>
            <label className="field">
              <span className="label">Arguments</span>
              <textarea value={form.argsText} onChange={(e) => set({ argsText: e.target.value })} rows={3} placeholder={'-y\n@modelcontextprotocol/server-github'} spellCheck={false} />
              <span className="hint">One argument per line.</span>
              {argWarning ? <span className="warn-text small">{argWarning}</span> : null}
              {shown('args')}
            </label>
          </>
        ) : (
          <label className="field">
            <span className="label">URL</span>
            <input value={form.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://example.com/mcp" spellCheck={false} />
            <span className="hint">No user name or password in the address: put a token in a header.</span>
            {shown('url')}
          </label>
        )}
        <div className="field">
          <span className="label">{pairLabel}</span>
          {form.pairs.map((pair, index) => (
            <div key={index} className="pair-row">
              <input aria-label={`${pairLabel} name ${index + 1}`} value={pair.key} onChange={(e) => set({ pairs: form.pairs.map((p, i) => (i === index ? { ...p, key: e.target.value } : p)) })} placeholder={stdio ? 'GITHUB_TOKEN' : 'Authorization'} spellCheck={false} autoComplete="off" />
              <input aria-label={`${pairLabel} value ${index + 1}`} type="password" value={pair.value} onChange={(e) => set({ pairs: form.pairs.map((p, i) => (i === index ? { ...p, value: e.target.value } : p)) })} placeholder="value" autoComplete="off" />
              <button type="button" className="button" onClick={() => set({ pairs: form.pairs.filter((_, i) => i !== index) })}>
                Remove
              </button>
            </div>
          ))}
          <div>
            <button type="button" className="button" onClick={() => set({ pairs: [...form.pairs, { key: '', value: '' }] })}>
              {stdio ? 'Add variable' : 'Add header'}
            </button>
          </div>
          <span className="hint">Values are not shown again after saving. To change one, remove the server and add it again.</span>
          {shown('pairs')}
        </div>
        {failure ? (
          <p className="form-error" role="alert">
            {failure}
          </p>
        ) : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={saving}>
            {saving ? 'Saving…' : 'Add server'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** A marketplace-declared command: shown whole, with its sha256, before anything runs (decision of the spec: never `-y` for this). */
interface PendingCommand {
  id: string
  command: string
  sha256: string
}

/**
 * "Install plugin" (slice 19c). Everything that runs `claude` or may use the network starts from a button here: adding a marketplace, "Show available",
 * Install. The marketplaces list is read from local files. Commands of one account run one at a time (the queue is in main), so a second click waits.
 */
export function InstallPluginSheet({ account, plugins, onClose, onChanged }: { account: Account; plugins: AccountPlugin[]; onClose(): void; onChanged(list: AccountPlugin[]): void }): React.JSX.Element {
  const [marketplaces, setMarketplaces] = useState<string[] | null>(null)
  const [source, setSource] = useState('')
  const [sourceTouched, setSourceTouched] = useState(false)
  const [available, setAvailable] = useState<AvailablePlugin[] | null>(null)
  const [installed, setInstalled] = useState<AccountPlugin[]>(plugins)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingCommand | null>(null)

  useEffect(() => {
    let live = true
    api.extensions.marketplaces(account.id).then(
      (list) => live && setMarketplaces(list),
      (error) => live && (setMarketplaces([]), setFailure(friendlyError(error)))
    )
    return () => {
      live = false
    }
  }, [account.id])

  const problem = sourceProblem(source)
  const rows = useMemo(() => (available ? availableRows(available, installed) : []), [available, installed])

  async function guarded(label: string, task: () => Promise<void>): Promise<void> {
    setBusy(label)
    setFailure(null)
    setDone(null)
    try {
      await task()
    } catch (error) {
      setFailure(friendlyError(error))
    }
    setBusy(null)
  }

  const addMarketplace = (event: React.FormEvent): Promise<void> | void => {
    event.preventDefault()
    setSourceTouched(true)
    if (problem || busy) return
    return guarded('marketplace', async () => {
      setMarketplaces(await api.extensions.addMarketplace(account.id, source.trim()))
      setSource('')
      setSourceTouched(false)
    })
  }

  const showAvailable = (): Promise<void> => guarded('listing', async () => setAvailable(await api.extensions.availablePlugins(account.id)))

  const install = (id: string, acceptSha256?: string): Promise<void> =>
    guarded(id, async () => {
      const result = await api.extensions.installPlugin(account.id, id, acceptSha256)
      if (result.kind === 'confirm-command') {
        setPending({ id, command: result.command, sha256: result.sha256 })
        return
      }
      setPending(null)
      const list = await api.extensions.plugins(account.id)
      setInstalled(list)
      onChanged(list)
      setAvailable((current) => current && current.map((a) => (a.id === id ? { ...a, installed: true } : a)))
      setDone(`${result.plugin.name} is installed. It is in new sessions of every profile on this account.`)
    })

  const working = busy !== null
  const renderRow = (row: AvailableRow): React.JSX.Element => (
    <li key={row.key} className="mcp-row ext-row">
      <code>{row.name}</code>
      <span className="ext-actions">
        <button className="button" disabled={!row.canInstall || working} onClick={() => void install(row.id)}>
          {busy === row.id ? 'Installing…' : 'Install'}
        </button>
      </span>
      {row.description ? <span className="muted small ext-detail">{row.description}</span> : null}
      {row.reason ? <span className="hint ext-detail">{row.reason}</span> : null}
    </li>
  )

  return (
    <Sheet title="Install plugin" onClose={onClose} wide>
      <div className="form">
        <p className="warn-text small" role="note">
          {PLUGIN_WARNING}
        </p>
        <p className="muted small">
          For every profile on <strong>{account.label}</strong>, in new sessions. Claunes asks <code>claude</code> to do it with this account's folder; nothing runs until you press a button.
        </p>
        <div className="field">
          <span className="label">Marketplaces of this account</span>
          {marketplaces === null ? <span className="muted">Loading…</span> : marketplaces.length === 0 ? <span className="muted">None yet. Add one below.</span> : <span className="chips flush">{marketplaces.map((m) => <span className="chip" key={m}>{m}</span>)}</span>}
        </div>
        <form className="field" onSubmit={(e) => void addMarketplace(e)} noValidate>
          <span className="label">Add a marketplace</span>
          <div className="pair-row ext-source-row">
            <input aria-label="Marketplace source" value={source} onChange={(e) => setSource(e.target.value)} placeholder="owner/repo, a git address or a folder" spellCheck={false} autoComplete="off" />
            <button type="submit" className="button" disabled={working}>
              {busy === 'marketplace' ? 'Adding…' : 'Add marketplace'}
            </button>
          </div>
          <span className="hint">No user name, password or token in the address: it would be visible in the process list. For a private repository, set up git in a terminal.</span>
          {sourceTouched && problem ? <span className="field-error">{problem}</span> : null}
        </form>
        <div className="field">
          <span className="label">Plugins</span>
          <div>
            <button className="button" onClick={() => void showAvailable()} disabled={working || (marketplaces?.length ?? 0) === 0}>
              {busy === 'listing' ? 'Loading…' : available ? 'Refresh the list' : 'Show available'}
            </button>
            <span className="muted small ext-inline-note"> The list may be fetched from the network.</span>
          </div>
          {available && rows.length === 0 ? <span className="muted">The marketplaces of this account list no plugins.</span> : null}
          {groupAvailable(rows).map((group) => (
            <div key={group.marketplace}>
              <h4 className="ext-group">{group.marketplace}</h4>
              <ul className="attached-list">{group.rows.map(renderRow)}</ul>
            </div>
          ))}
        </div>
        {pending ? (
          <div className="ext-confirm" role="alertdialog" aria-label="Confirm the marketplace command">
            <p className="small">
              <strong>{pending.id}</strong> is installed by a command that its marketplace declares. It runs on this machine with your rights:
            </p>
            <code className="ext-command">{pending.command}</code>
            <p className="muted small">sha256 {pending.sha256}</p>
            <div className="form-actions">
              <button className="button" onClick={() => setPending(null)} disabled={working}>
                Cancel
              </button>
              <button className="button destructive" onClick={() => void install(pending.id, pending.sha256)} disabled={working}>
                {busy === pending.id ? 'Installing…' : 'Run this command and install'}
              </button>
            </div>
          </div>
        ) : null}
        {working && busy !== 'listing' ? <p className="muted small">Working… another command on this account may be running first.</p> : null}
        {done ? <p className="small" role="status">{done}</p> : null}
        {failure ? (
          <p className="form-error" role="alert">
            {failure}
          </p>
        ) : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Sheet>
  )
}

/**
 * The options (`userConfig`) of one installed plugin (decision 115). A non-sensitive value is saved by `claude plugin configure --values-stdin` and
 * reaches the plugin in new sessions; a sensitive one is kept by the CLI in the keychain, so it only gets the terminal command.
 */
export function PluginOptionsSheet({ account, plugin, onClose }: { account: Account; plugin: AccountPlugin; onClose(): void }): React.JSX.Element {
  const [fields, setFields] = useState<PluginOptionField[] | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const apply = (list: PluginOptionField[]): void => {
    setFields(list)
    setValues(Object.fromEntries(list.filter((f) => !f.sensitive).map((f) => [f.key, f.value ?? ''])))
  }

  useEffect(() => {
    let live = true
    api.extensions.pluginOptions(account.id, plugin.id).then(
      (list) => live && apply(list),
      (error) => live && (setFields([]), setFailure(friendlyError(error)))
    )
    return () => {
      live = false
    }
  }, [account.id, plugin.id])

  const changed = (fields ?? []).filter((f) => !f.sensitive && (values[f.key] ?? '') !== (f.value ?? ''))

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    if (changed.length === 0 || saving) return
    setSaving(true)
    setFailure(null)
    setSaved(false)
    try {
      apply(await api.extensions.configurePlugin(account.id, plugin.id, Object.fromEntries(changed.map((f) => [f.key, values[f.key] ?? '']))))
      setSaved(true)
    } catch (error) {
      setFailure(friendlyError(error))
    }
    setSaving(false)
  }

  return (
    <Sheet title={`Options of ${plugin.name}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => void save(e)} noValidate>
        {fields === null ? <p className="muted">Loading…</p> : null}
        {fields !== null && fields.length === 0 && !failure ? (
          <>
            <p className="muted">This plugin declares no options of its own.</p>
            <p className="muted small">If its marketplace declares options for it, set them in a terminal:</p>
            <code className="ext-command">{configureHint(account.configDir, plugin.id)}</code>
          </>
        ) : null}
        {(fields ?? []).map((f) =>
          f.sensitive ? (
            <div className="field" key={f.key}>
              <span className="label">{f.title}</span>
              <span className="hint">{f.description}</span>
              <span className="hint">This option is sensitive. The CLI keeps it in the keychain, which Claunes does not touch. Set it in a terminal:</span>
              <code className="ext-command">{configureHint(account.configDir, plugin.id)}</code>
            </div>
          ) : (
            <label className="field" key={f.key}>
              <span className="label">
                {f.title}
                {f.required ? ' (required)' : ''}
              </span>
              <input value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} spellCheck={false} autoComplete="off" />
              {f.description ? <span className="hint">{f.description}</span> : null}
            </label>
          )
        )}
        <p className="muted small">Saved values are given to the plugin in new sessions, in a file only you can read.</p>
        {saved ? <p className="small" role="status">Saved. New sessions get it.</p> : null}
        {failure ? (
          <p className="form-error" role="alert">
            {failure}
          </p>
        ) : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose} disabled={saving}>
            Close
          </button>
          <button type="submit" className="button primary" disabled={saving || changed.length === 0}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
