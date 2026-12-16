import { useState } from 'react'

/** Slice 186c (P24): the input type of the token field: a password field until Show. */
export function tokenInputType(shown: boolean): 'password' | 'text' {
  return shown ? 'text' : 'password'
}

/**
 * The token of a local model account: a password field with a Show button. The token is never printed as text, only held as the value of the
 * input; it appears in no log and not in the Settings overview.
 */
export function TokenField({ value, onChange, id, disabled = false }: { value: string; onChange(next: string): void; id?: string; disabled?: boolean }): React.JSX.Element {
  const [shown, setShown] = useState(false)
  return (
    <span className="token-field">
      <input id={id} type={tokenInputType(shown)} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} autoComplete="off" spellCheck={false} aria-label="Token" />
      <button type="button" className="button" onClick={() => setShown((s) => !s)} aria-pressed={shown} disabled={disabled}>
        {shown ? 'Hide' : 'Show'}
      </button>
    </span>
  )
}
