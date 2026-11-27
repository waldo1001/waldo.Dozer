/** True when the app runs on Windows. The renderer has no `process`; the user agent of Electron's Chromium names the OS. */
export function isWindowsHost(userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /\bWindows\b/.test(userAgent)
}
