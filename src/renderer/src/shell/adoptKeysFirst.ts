import { adoptOldKeys } from './oldKeys'

// Slice 190e: imported first by main.tsx, so the old window layout keys are copied to the new names before any other module reads localStorage.
try {
  adoptOldKeys(window.localStorage)
} catch {
  // A window without usable storage (a locked profile) simply starts with defaults.
}
