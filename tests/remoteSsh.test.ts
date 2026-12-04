import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { REMOTE_COMMAND, asSshChild, isSshTarget, sshArgs, sshBinary, sshEnv } from '../src/main/remote/ssh'

describe('ssh child (122d, B3.3)', () => {
  it('sshArgs is exactly the list of B3.3', () => {
    expect(sshArgs('waldo@macmini')).toEqual(['-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--', 'waldo@macmini', 'exec nc -U "$HOME/.claunes/remote/host.sock"'])
    expect(REMOTE_COMMAND).toBe('exec nc -U "$HOME/.claunes/remote/host.sock"')
  })

  it('a target that is an option, holds a space or is empty throws', () => {
    for (const target of ['-oProxyCommand=x', 'a b', '', ' ', 'a;b', 'a\nb', '.x', `a${'b'.repeat(253)}`]) {
      expect(() => sshArgs(target)).toThrow('That is not an ssh target.')
    }
    expect(isSshTarget('waldo@waldomacmini1')).toBe(true)
    expect(isSshTarget('mini.local')).toBe(true)
    expect(isSshTarget('-x')).toBe(false)
  })

  it('sshEnv passes exactly HOME, USER, PATH, SSH_AUTH_SOCK and LANG, PATH from the login shell', () => {
    const env = sshEnv({ HOME: '/h', USER: 'u', SSH_AUTH_SOCK: '/s', LANG: 'C', ANTHROPIC_API_KEY: 'k', GH_TOKEN: 't', PATH: '/usr/bin' }, '/bin')
    expect(Object.keys(env).sort()).toEqual(['HOME', 'LANG', 'PATH', 'SSH_AUTH_SOCK', 'USER'])
    expect(env['PATH']).toBe('/bin')
  })

  it('sshEnv without a login-shell PATH falls back to the base PATH and leaves out what is not set', () => {
    const env = sshEnv({ HOME: '/h', PATH: '/usr/bin:/bin' }, undefined)
    expect(env).toEqual({ HOME: '/h', PATH: '/usr/bin:/bin' })
  })

  it('sshBinary: a test copy uses CLAUNES_REMOTE_SSH or null, a normal copy ignores it', () => {
    expect(sshBinary({ CLAUNES_REMOTE_SSH: '/x' }, true)).toBe('/x')
    expect(sshBinary({}, true)).toBeNull()
    expect(sshBinary({ CLAUNES_REMOTE_SSH: '/x' }, false, 'darwin')).toBe('ssh')
  })

  it('asSshChild ends on close, after the stdio drained, not on exit', () => {
    const emitter = new EventEmitter()
    const child = Object.assign(emitter, { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() }) as unknown as ChildProcess
    const wrapped = asSshChild(child)
    const ended = vi.fn()
    const failed = vi.fn()
    wrapped.on('exit', ended)
    wrapped.on('error', failed)
    emitter.emit('exit', 255)
    expect(ended).not.toHaveBeenCalled()
    emitter.emit('close', 255)
    expect(ended).toHaveBeenCalledWith(255)
    emitter.emit('error', new Error('x'))
    expect(failed).toHaveBeenCalledTimes(1)
    wrapped.kill('SIGTERM')
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
  })
})
