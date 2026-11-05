import type { ArchiveIndex } from './service'

let instance: ArchiveIndex | undefined

/** The running index of the app (set by `main/index.ts`); `undefined` in tests and before startup. */
export function getArchiveIndex(): ArchiveIndex | undefined {
  return instance
}

export function setArchiveIndex(index: ArchiveIndex | undefined): void {
  instance = index
}
