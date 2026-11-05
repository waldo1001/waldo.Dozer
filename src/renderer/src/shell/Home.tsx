import { dynexPrefill, needsDynexOnboarding } from '../profiles/onboarding'
import { useShell } from './ShellProvider'

/** Home: "Pick a session", or, while only the source-only ~/.claude profile exists, the offer to create the Dynex profile (decision 60). */
export function Home(): React.JSX.Element {
  const { state, openCreate } = useShell()
  const prefill = state.loaded && needsDynexOnboarding(state.profiles) ? dynexPrefill(state.profiles) : null
  return (
    <div className="home">
      <h1>Pick a session</h1>
      <p className="muted">Sessions of your profiles will appear in the sidebar. Choose a profile to see its account and settings.</p>
      {prefill ? (
        <section className="card intro home-card" aria-label="Create your Dynex profile">
          <h3>No profile with a login yet</h3>
          <p>
            Sessions run in profiles of their own, each with its own login. The ~/.claude folder only supplies shared skills, settings and MCP servers. Create the
            Dynex profile, log in, and it shares everything from ~/.claude.
          </p>
          <button className="button primary" onClick={() => openCreate(prefill)}>
            Create your Dynex profile
          </button>
        </section>
      ) : null}
    </div>
  )
}
