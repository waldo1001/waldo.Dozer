import type { ClaunesApi } from '../../../shared/contracts'

/** B5.4 (P20): the 2D | 3D control remembers its choice in the app settings. */
export async function chooseView(api: Pick<ClaunesApi, 'settings'>, is3d: boolean): Promise<void> {
  await api.settings.update({ brain3d: is3d })
}
