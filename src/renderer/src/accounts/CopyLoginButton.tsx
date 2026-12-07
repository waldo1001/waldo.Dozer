import { useEffect, useRef, useState } from 'react'
import type { LoginCommandsResult } from '../../../shared/contracts'
import { COPY_LOGIN_SECRETS, copyLoginLabel, createCopyLoginController, type CopyLoginController, type CopyLoginState } from './copyLogin'

/**
 * Slice 154b (B6.4): "Copy login commands", the feedback on the button (`Copied` / `Could not copy`), main's reason in a line under it, and the
 * secrets warning when the row is known to hold secrets or a copy reported them. `className` is the button style of the screen it stands in.
 */
export function CopyLoginButton({ run, knownSecrets = false, className = 'button' }: { run(): Promise<LoginCommandsResult>; knownSecrets?: boolean; className?: string }): React.JSX.Element {
  const [state, setState] = useState<CopyLoginState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [secrets, setSecrets] = useState(false)
  const latestRun = useRef(run)
  latestRun.current = run
  const controller = useRef<CopyLoginController | null>(null)
  useEffect(() => {
    const created = createCopyLoginController({
      run: () => latestRun.current(),
      onState: (next, detail) => {
        setState(next)
        setError(detail.error)
        setSecrets(detail.secrets)
      }
    })
    controller.current = created
    return () => created.dispose()
  }, [])
  return (
    <div className="copy-login">
      <button type="button" className={className} onClick={() => void controller.current?.copy()}>
        {copyLoginLabel(state)}
      </button>
      {error !== null ? (
        <p className="form-error small" role="alert">
          {error}
        </p>
      ) : null}
      {knownSecrets || secrets ? <p className="muted small">{COPY_LOGIN_SECRETS}</p> : null}
    </div>
  )
}
