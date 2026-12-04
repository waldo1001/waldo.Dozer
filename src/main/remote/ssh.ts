import type { ChildProcess } from 'node:child_process'
import { win32 } from 'node:path'
import type { SshChild } from './client'

/** The remote command: ends in the host's socket. The one constant to change when a probe (M1) shows another form is needed. */
export const REMOTE_COMMAND = 'exec nc -U "$HOME/.claunes/remote/host.sock"'

const TARGET = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,252}$/

/** B3.1 and B3.3: a name `ssh` takes as a destination, never as an option (the first character is a letter or digit). */
export function isSshTarget(target: string): boolean {
  return TARGET.test(target)
}

/** B3.3: exactly these arguments. `--` ends the options, so a target can never be one. Throws `That is not an ssh target.` */
export function sshArgs(target: string): string[] {
  if (!isSshTarget(target)) throw new Error('That is not an ssh target.')
  return ['-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--', target, REMOTE_COMMAND]
}

export const WINDOWS_SSH_ENV_NAMES = ['SystemRoot', 'windir', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'ProgramData'] as const

/**
 * B3.3: the ssh child gets only what ssh needs: HOME and USER, the login shell's PATH, the agent socket and LANG. No token or
 * API key of this process travels into it (decision 80). Claunes reads no key and no ~/.ssh file (decision 136).
 */
export function sshEnv(base: NodeJS.ProcessEnv, loginShellPath: string | undefined, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  const names: readonly string[] = platform === 'win32' ? ['HOME', 'USER', 'SSH_AUTH_SOCK', 'LANG', ...WINDOWS_SSH_ENV_NAMES] : ['HOME', 'USER', 'SSH_AUTH_SOCK', 'LANG']
  for (const key of names) {
    const value = base[key]
    if (value !== undefined) out[key] = value
  }
  const path = loginShellPath ?? base['PATH']
  if (path !== undefined) out['PATH'] = path
  return out
}

/** Slice 149 (B3, P5): the OpenSSH Client of Windows, never an `ssh` found on PATH. */
export function windowsSshPath(env: NodeJS.ProcessEnv): string {
  return win32.join(env['SystemRoot'] || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
}

/** B3.3 (P14): a test copy attaches only through `CLAUNES_REMOTE_SSH` (null without it); a normal copy ignores that variable. */
export function sshBinary(env: NodeJS.ProcessEnv, testCopy: boolean, platform: NodeJS.Platform = process.platform): string | null {
  if (!testCopy) return platform === 'win32' ? windowsSshPath(env) : 'ssh'
  const fake = env['CLAUNES_REMOTE_SSH']
  return fake !== undefined && fake !== '' ? fake : null
}

/**
 * B3.5: the client reads ssh's last stderr line to tell why it failed, so the end of the child is its `close` (stdio drained), not its
 * `exit`: Node may report `exit` before the last stderr bytes are read (seen in the smoke: the line was lost and every failure read as
 * `Could not reach`).
 */
export function asSshChild(child: ChildProcess): SshChild {
  return {
    stdin: child.stdin as NodeJS.WritableStream,
    stdout: child.stdout as NodeJS.ReadableStream,
    stderr: child.stderr as NodeJS.ReadableStream,
    kill: (signal) => void child.kill(signal),
    on: (event, listener) => {
      if (event === 'exit') child.on('close', (code) => listener(code))
      else child.on('error', (error) => listener(error))
    }
  }
}
