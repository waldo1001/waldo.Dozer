import type { ClaunesApi, SessionId } from '../../../shared/contracts'

/** B7.3: Allow and Deny answer the pending permission. Null on success; the rejection's message otherwise (the panel shows it and stays open). */
export async function answerPermission(api: Pick<ClaunesApi, 'sessions'>, sessionId: SessionId, requestId: string, choice: 'allow' | 'deny'): Promise<string | null> {
  try {
    await api.sessions.answer(sessionId, requestId, choice === 'allow' ? { kind: 'allow_once' } : { kind: 'deny' })
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** B5.4 (P20): the 2D | 3D control remembers its choice in the app settings. */
export async function chooseView(api: Pick<ClaunesApi, 'settings'>, is3d: boolean): Promise<void> {
  await api.settings.update({ brain3d: is3d })
}
