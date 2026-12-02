export function ensureElectron(options: {
  load: () => string
  exists: (path: string) => boolean
  distDir: string
}): { ok: true; path: string } | { ok: false; message: string }
