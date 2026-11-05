/**
 * The sign-in URL in the output of `claude auth login` (docs/SDK-FACTS.md, "Login output"): the first `https://` URL.
 * CLI 2.1.318 prints `If the browser didn't open, visit: <url>` on its own line; with a terminal that supports hyperlinks
 * it could wrap the URL in an OSC 8 escape, so escapes are removed first and a URL ends at whitespace, a quote, an angle
 * bracket or any control character. Returns null while no URL has arrived. Never makes anything clickable.
 */
// eslint-disable-next-line no-control-regex
const OSC = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g
// eslint-disable-next-line no-control-regex
const CSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
// eslint-disable-next-line no-control-regex
const URL_PATTERN = /https:\/\/[^\s"'<>\u0000-\u001f\u007f]+/

export function extractSignInUrl(output: string): string | null {
  // An OSC 8 link holds the URL twice (target and text); keep the text so the target is not read as part of it.
  const unwrapped = output.replace(/\u001b\]8;[^\u0007\u001b]*(?:\u0007|\u001b\\)([^\u001b]*)\u001b\]8;;(?:\u0007|\u001b\\)/g, '$1')
  const plain = unwrapped.replace(OSC, '').replace(CSI, '')
  return URL_PATTERN.exec(plain)?.[0] ?? null
}
