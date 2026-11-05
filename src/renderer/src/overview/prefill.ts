/**
 * Pure decisions behind the New session dialog prefill (decision 77): which profile and folder are preselected, and how
 * the remembered profile of a space follows the chosen folder. The component only wires them to its state.
 */

export interface PrefillState {
  profileId: string
  projectPath: string
  /** True once the profile was chosen explicitly (by the caller or in the dialog); the folder then no longer changes it. */
  profileTouched: boolean
}

export interface PrefillContext {
  /** Ids of the profiles that can start a session, in list order. */
  startableIds: readonly string[]
  /** Space path -> last-used profile id (`Space.lastProfileId`). */
  remembered: Readonly<Record<string, string | null>>
  /** Decision 88: space path -> pinned profile id (`Space.defaultProfileId`); wins over `remembered`. Absent: no pins. */
  pinned?: Readonly<Record<string, string | null>>
}

/** The profile a folder preselects: its pin, else its last-used profile, each only when startable; null otherwise or for ''. */
export function preselectFor(path: string, context: PrefillContext): string | null {
  if (path === '') return null
  for (const id of [context.pinned?.[path] ?? null, context.remembered[path] ?? null]) {
    if (id !== null && context.startableIds.includes(id)) return id
  }
  return null
}

/**
 * Opened from a space: its folder, and the profile passed in (the space's), else the folder's pin or remembered one, else the
 * first. Opened with Cmd+N: no folder yet and the first profile, unless the caller names one (which then counts as chosen).
 */
export function initialPrefill(input: PrefillContext & { initialProfileId?: string; initialProjectPath?: string }): PrefillState {
  const projectPath = input.initialProjectPath ?? ''
  const given = input.initialProfileId !== undefined && input.startableIds.includes(input.initialProfileId) ? input.initialProfileId : null
  const profileId = given ?? preselectFor(projectPath, input) ?? input.startableIds[0] ?? ''
  return { profileId, projectPath, profileTouched: given !== null && projectPath === '' }
}

/** A folder was chosen (recent chip, Browse, typed path, or the default): the pinned or remembered profile follows unless the user picked one. */
export function chooseFolder(state: PrefillState, path: string, context: PrefillContext): PrefillState {
  if (state.profileTouched) return { ...state, projectPath: path }
  return { ...state, projectPath: path, profileId: preselectFor(path, context) ?? state.profileId }
}

export function chooseProfile(state: PrefillState, profileId: string): PrefillState {
  return { ...state, profileId, profileTouched: true }
}

/**
 * The profile list arrives or refreshes after the dialog opened: keep the selection while it can still start a session,
 * otherwise take the folder's pinned or remembered profile, then the first one (so Start never stays disabled for want of a selection).
 */
export function reconcileProfile(state: PrefillState, context: PrefillContext): PrefillState {
  if (state.profileId !== '' && context.startableIds.includes(state.profileId)) return state
  const profileId = preselectFor(state.projectPath, context) ?? context.startableIds[0] ?? ''
  return profileId === state.profileId ? state : { ...state, profileId }
}
