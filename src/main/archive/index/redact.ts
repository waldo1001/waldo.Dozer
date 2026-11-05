/**
 * Decision 33: known secret patterns are masked in the index only; archive copies stay byte-exact. Pure.
 * A masked token keeps its first 4 characters so it stays recognisable ("ghp_[redacted]"); values shorter than
 * 12 characters are masked completely. Every pattern is linear: no nested quantifiers over overlapping classes.
 */

const MASK = '[redacted]'

function mask(value: string): string {
  return value.length >= 12 ? value.slice(0, 4) + MASK : MASK
}

const VALUE = `(?:"[^"\\r\\n]{1,500}"|'[^'\\r\\n]{1,500}'|[^\\s&"'<>]+)`
const KEYWORDS = '(?:password|passwd|pwd|token|secret|api[_-]?key|apikey)'

type Rule = [RegExp, (...groups: string[]) => string]

const RULES: Rule[] = [
  // Private key blocks, also when the size cap cut the END line off.
  [/(-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----)[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g, (_m, begin) => `${begin}${MASK}`],
  // JWT: three dot separated base64url parts.
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, (m) => mask(m)],
  // Authorization header values, plain or as a JSON string.
  [/\b((?:Proxy-)?Authorization"?\s*:\s*"?)([^"\r\n]+)/gi, (_m, head, value) => `${head}${mask(value.trimEnd())}`],
  // Anthropic, OpenAI-style, GitHub, Slack, AWS.
  [/\bsk-ant-[A-Za-z0-9_-]{8,}/g, (m) => mask(m)],
  [/\bsk-[A-Za-z0-9]{20,}/g, (m) => mask(m)],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, (m) => mask(m)],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, (m) => mask(m)],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, (m) => mask(m)],
  [/\bAKIA[0-9A-Z]{16}\b/g, (m) => mask(m)],
  // Bearer tokens; prose such as "Bearer authentication" survives because a token has a digit or is long.
  [/\bBearer\s+((?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{8,}|[A-Za-z0-9._~+/=-]{20,})/g, (m, token) => m.slice(0, m.length - token.length) + mask(token)],
  // Connection strings: scheme://user:password@host
  [/((?<![A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]{0,30}:\/\/[^\s/:@]{1,200}:)([^\s/@]{1,500})(@)/g, (_m, head, _pw, at) => `${head}${MASK}${at}`],
  // password=…, pwd=…, token=… in query strings and env-style lines.
  [new RegExp(`(${KEYWORDS}\\w{0,20}\\s{0,3}=\\s{0,3})(${VALUE})`, 'gi'), (_m, head, value) => `${head}${maskQuoted(value)}`],
  // "password": "…" in JSON.
  [new RegExp(`("${KEYWORDS}\\w{0,20}"\\s{0,3}:\\s{0,3})("[^"\\r\\n]{1,500}")`, 'gi'), (_m, head, value) => `${head}${maskQuoted(value)}`]
]

/** `"value"` keeps its quotes, so the surrounding syntax stays readable. */
function maskQuoted(value: string): string {
  const q = value[0]
  if ((q === '"' || q === "'") && value.length >= 2 && value[value.length - 1] === q) return `${q}${mask(value.slice(1, -1))}${q}`
  return mask(value)
}

export function redact(text: string): string {
  if (text.length === 0) return text
  let out = text
  for (const [pattern, replace] of RULES) {
    pattern.lastIndex = 0
    out = out.replace(pattern, replace as (substring: string, ...args: string[]) => string)
  }
  return out
}
