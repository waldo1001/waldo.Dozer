/**
 * Where a link click may lead. Pure, so the main process (window open and navigation handlers) and the renderer
 * (which links to mark) share one rule: only http and https leave the app, and only through the system browser.
 */

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

const isWeb = (u: URL): boolean => u.protocol === 'http:' || u.protocol === 'https:'

/** True for an absolute http(s) href. Relative links, anchors, mailto: and everything else are false. */
export function isExternalHref(href: string | undefined): boolean {
  if (!href) return false
  const u = parse(href)
  return u !== null && isWeb(u)
}

/** `window.open` / `target="_blank"`: never a new app window; http(s) goes to the system browser. */
export function decideWindowOpen(url: string): { openExternal: string | null } {
  const u = parse(url)
  return { openExternal: u !== null && isWeb(u) ? u.href : null }
}

function sameDocument(a: URL, b: URL): boolean {
  if (a.protocol !== b.protocol) return false
  if (a.protocol === 'file:') return a.pathname === b.pathname
  return a.origin === b.origin && a.pathname === b.pathname
}

/**
 * `will-navigate`: the app may reload or re-query its own document; any other target is blocked. An http(s) target
 * is handed to the system browser instead.
 */
export function decideNavigation(url: string, appUrl: string): { allow: boolean; openExternal: string | null } {
  const target = parse(url)
  const app = parse(appUrl)
  if (target !== null && app !== null && sameDocument(target, app)) return { allow: true, openExternal: null }
  return { allow: false, openExternal: target !== null && isWeb(target) ? target.href : null }
}
