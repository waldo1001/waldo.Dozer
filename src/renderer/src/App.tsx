import { ChatFixtureRoute, chatFixtureRequested } from './chat/ChatFixtureRoute'
import { NewProfileSheet, ProfileScreen } from './profiles/ProfileScreen'
import { Home } from './shell/Home'
import { Layout } from './shell/Layout'
import { SettingsScreen } from './shell/SettingsScreen'
import { ShellProvider, useShell } from './shell/ShellProvider'

function Detail(): React.JSX.Element {
  const { state } = useShell()
  const { route } = state
  if (route.kind === 'profile') return <ProfileScreen key={String(route['profileId'])} profileId={String(route['profileId'])} />
  if (route.kind === 'settings') return <SettingsScreen />
  // Until slice 08 wires a real session view: the chat fixture, reached from Settings ("Chat fixture").
  if (route.kind === 'fixture') {
    return (
      <div className="detail-fixture">
        <ChatFixtureRoute />
      </div>
    )
  }
  return <Home />
}

/**
 * Composition root (slice 05 owns it; later slices add one import and one element each).
 * Layout slots: `top` (above the profiles, slice 08's Needs me) and `tree` (below them, slice 08's session tree).
 * CLAUNES_FIXTURE=chat (?fixture=chat) still opens the bare chat fixture, as slice 07 set it up.
 */
export function App(): React.JSX.Element {
  if (chatFixtureRequested()) return <ChatFixtureRoute />
  return (
    <ShellProvider>
      <Layout>
        <Detail />
      </Layout>
      <NewProfileSheet />
    </ShellProvider>
  )
}
