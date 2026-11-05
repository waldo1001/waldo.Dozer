import { firstProfilePrefill, needsFirstProfile } from '../profiles/onboarding'
import { useShell } from './ShellProvider'

/** Home: "Pick a session", or, while only the source-only ~/.claude profile exists, the offer to create your first profile (decisions 60 and 61). */
export function Home(): React.JSX.Element {
  const { state, openCreate } = useShell()
  const prefill = state.loaded && needsFirstProfile(state.profiles) ? firstProfilePrefill(state.profiles) : null
  return (
    <div className="home">
      <h1>Pick a session</h1>
      <p className="muted">Sessions of your profiles will appear in the sidebar. Choose a profile to see its account and settings.</p>
      {prefill ? (
        <section className="card intro home-card" aria-label="Create your first profile">
          <h3>No profile with a login yet</h3>
          <p>
            A profile is one Claude account with its own login and history. By default it shares skills and settings from ~/.claude, so you set them up once.
          </p>
          <button className="button primary" onClick={() => openCreate(prefill)}>
            Create your first profile
          </button>
        </section>
      ) : null}
    </div>
  )
}
