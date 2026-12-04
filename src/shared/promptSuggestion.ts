/** Slice 150 (decision 1666, P12): what a prompt suggestion from the SDK must look like to be kept. */
export const PROMPT_SUGGESTION_MAX = 500

/** The trimmed text, or null when it is not a string, is empty after trimming, or is longer than `PROMPT_SUGGESTION_MAX`. */
export function cleanSuggestion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (text === '' || text.length > PROMPT_SUGGESTION_MAX) return null
  return text
}
