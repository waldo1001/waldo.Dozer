export function loadParser(opts: {
  repo: string
  cacheRoot: string
  install: (folder: string, packages: string[]) => void
}): Promise<(file: string, source: string) => { program: unknown; errors: unknown[] }>
