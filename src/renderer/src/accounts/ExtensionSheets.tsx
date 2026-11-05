import { useState } from 'react'
import type { Account, McpServerOption } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { Sheet } from '../shell/Sheet'
import { blankMcpForm, clashNote, MCP_NAME_MAX, secretArgWarning, toServerInput, validateMcpForm, type McpFormValues, type McpTransport } from './extensions'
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
