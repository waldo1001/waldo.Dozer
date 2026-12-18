const OLD_PREFIX = 'claunes.'
const NEW_PREFIX = 'dozer.'

/**
 * Slice 190c (P7): at window start each `claunes.*` key of localStorage is copied to `dozer.*` when the new key is missing. The old key
 * stays (the bridge may still be opened beside, and a copy is the safe direction). Returns how many keys were copied. Called first by `adoptKeysFirst.ts` (slice 190e).
 */
export function adoptOldKeys(storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem'>): number {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key !== null && key.startsWith(OLD_PREFIX)) keys.push(key)
  }
  let copied = 0
  for (const key of keys) {
    const target = NEW_PREFIX + key.slice(OLD_PREFIX.length)
    if (storage.getItem(target) !== null) continue
    const value = storage.getItem(key)
    if (value === null) continue
    storage.setItem(target, value)
    copied++
  }
  return copied
}
