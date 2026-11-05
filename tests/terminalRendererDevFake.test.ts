import { describe, expect, it, vi } from 'vitest'
import { createDevFakeSdk } from '../src/main/sessions/devFakeSdk'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import type { ChatEvent } from '../src/shared/contracts'
import { codeBlockOf } from '../src/renderer/src/chat/runScript'
import { commandText, isRunnableLang } from '../src/shared/runnable'
import { fakeSetupDeps, makeProfile } from './fakes/sessionsHarness'

/** The smoke of slice 24b needs the dev fake to answer a "script" prompt with shell blocks (B8, Smoke). */
describe('dev fake "script" keyword', () => {
  it('answers with two bash blocks, a console block and a ts block', async () => {
    const events: ChatEvent[] = []
    const manager = new SessionManager({
      sdk: createDevFakeSdk({ stepMs: 1 }),
      getProfile: (id) => makeProfile({ id }),
      ...fakeSetupDeps().deps,
      repository: new InMemorySessionRepository(),
      emit: (event, payload) => {
        if (event === 'session:event') events.push((payload as { event: ChatEvent }).event)
      },
      loginShellPath: async () => undefined,
      claudePath: '/never/spawned',
      onAuthFailure: vi.fn()
    })
    const s = await manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'send me a script' })
    await vi.waitFor(() => expect(manager.list().find((x) => x.id === s.id)!.status).toBe('idle'), { timeout: 3000 })
    const reply = events.find((e) => e.type === 'assistant_message')
    const text = reply?.type === 'assistant_message' && reply.blocks[0]?.type === 'text' ? reply.blocks[0].text : ''
    const fences = [...text.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map((m) => ({ lang: m[1] || null, body: m[2] ?? '' }))
    expect(fences.map((f) => f.lang)).toEqual(['bash', 'console', 'bash', 'ts'])
    expect(fences[0]!.body).toContain('echo claunes-run-ok "$CLAUNES_AGENTS_SESSION" && pwd && echo "cfg=$CLAUDE_CONFIG_DIR"')
    expect(commandText('console', fences[1]!.body)).toBe('echo console-ok')
    expect(fences[2]!.body.trim()).toBe('sleep 5')
    expect(fences.map((f) => isRunnableLang(f.lang))).toEqual([true, true, true, false])
    expect(codeBlockOf({ children: [{ type: 'element', tagName: 'code', properties: { className: ['hljs', 'language-Bash'] }, children: [{ type: 'text', value: 'ls\n' }] }] })).toEqual({ lang: 'bash', text: 'ls\n' })
  })
})
