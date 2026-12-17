/**
 * Slice 190b (decisions 2137-2153, P2, P14): the app is Claunes Agents up to the bridge release and Dozer from version 1.0.0.
 * One place says which names a version carries: the zip, the bundle (or Windows folder), its identifier.
 */
export interface AppNames {
  app: 'Claunes Agents' | 'Dozer'
  bundleId: string
  zipStem: 'waldo.Claunes.Agents' | 'waldo.Dozer'
}

const CLAUNES: AppNames = { app: 'Claunes Agents', bundleId: 'be.waldo.claunes.agents', zipStem: 'waldo.Claunes.Agents' }
const DOZER: AppNames = { app: 'Dozer', bundleId: 'be.waldo.dozer', zipStem: 'waldo.Dozer' }

/** A major version of 1 or higher is Dozer; everything else, also text that is not `X.Y.Z`, is Claunes Agents. */
export function namesFor(version: string): AppNames {
  const match = /^(\d+)\.\d+\.\d+$/.exec(version)
  return match && Number(match[1]) >= 1 ? { ...DOZER } : { ...CLAUNES }
}
