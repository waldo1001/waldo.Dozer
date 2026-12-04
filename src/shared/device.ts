/** Slice 149 (B1): the word for the computer a window runs on, in the texts that name "this" side. */
export type Device = 'Mac' | 'PC'

export function deviceWord(windows: boolean): Device {
  return windows ? 'PC' : 'Mac'
}
