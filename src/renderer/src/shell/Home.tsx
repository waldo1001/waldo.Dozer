import { firstProfilePrefill, onboardingStage } from '../profiles/onboarding'
import { SeasonGreeting } from '../seasonal/SeasonGreeting'
import { ThemeBackdrop } from '../theme/ThemeBackdrop'
import { useShell } from './ShellProvider'

/**
 * Home: generic onboarding (decision 61, no names): "Add your first account", then "Create your first profile";
 * with both in place "Pick a session".
 */
export function Home(): React.JSX.Element {
  const { state, openCreate, openAddAccount } = useShell()
  const stage = state.loaded ? onboardingStage(state.accounts, state.profiles) : 'ready'
  if (stage === 'add-account') {
    return (
      <div className="home">
        <ThemeBackdrop place="empty" />
        <SeasonGreeting />
        <h1>Welcome</h1>
        <p className="muted">Claunes runs Claude Code sessions for several Claude accounts side by side.</p>
        <section className="card intro home-card" aria-label="Add your first account">
          <h3>Add your first account</h3>
          <p>An account is one Claude login. Give it a label you will recognise, then sign in through your browser. You can add more accounts later.</p>
          <button className="button primary" onClick={() => openAddAccount({ thenLogin: true })}>
            Add your first account
          </button>
        </section>
      </div>
    )
  }
  if (stage === 'create-profile') {
    const prefill = firstProfilePrefill(state.accounts)
    return (
      <div className="home">
        <ThemeBackdrop place="empty" />
        <SeasonGreeting />
        <h1>Welcome</h1>
        <p className="muted">Your account is ready. Sessions start from a profile.</p>
        <section className="card intro home-card" aria-label="Create your first profile">
          <h3>Create your first profile</h3>
          <p>
            A profile is a named setup on one account: a color and icon, the skills, agents and settings you share from ~/.claude, and the MCP servers it uses.
            Several profiles can use the same account.
          </p>
          <button className="button primary" onClick={() => openCreate(prefill ?? undefined)}>
            Create your first profile
          </button>
        </section>
      </div>
    )
  }
  return (
    <div className="home">
      <ThemeBackdrop place="empty" />
      <SeasonGreeting />
      <h1>Pick a session</h1>
      <p className="muted">Sessions of your profiles will appear in the sidebar. Choose a profile or an account to see its settings.</p>
    </div>
  )
}
