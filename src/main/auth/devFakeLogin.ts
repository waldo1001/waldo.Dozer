import { spawn } from 'node:child_process'
import type { CliRunner } from '../platform/cli'

/**
 * Only loaded when CLAUNES_FAKE_LOGIN=1 (smoke tests): `claude auth login` is replaced by a tiny script that behaves like
 * the real one (docs/SDK-FACTS.md, "Login output and stdin") without any browser or account: it prints the sign-in URL
 * and the paste prompt, waits for one line on stdin, echoes it and exits 0. The command line carries `claunes-fake-login`
 * so `pgrep -f claunes-fake-login` finds it. Every other command goes to the wrapped runner.
 */
export const FAKE_LOGIN_MARKER = 'claunes-fake-login'

const SCRIPT = `
process.stdout.write("Opening browser to sign in\\u2026\\n");
process.stdout.write("If the browser didn't open, visit: https://claude.ai/oauth/authorize?code=true&client_id=fake&state=fake\\n");
process.stdout.write("Paste code here if prompted > ");
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  const end = buffer.indexOf("\\n");
  if (end < 0) return;
  process.stdout.write("\\nFake login received: " + buffer.slice(0, end) + "\\nLogin successful.\\n");
  process.exit(0);
});
setInterval(() => undefined, 1000);
`

export function createFakeLoginCli(real: CliRunner): CliRunner {
  return {
    run: (args, env, options) => real.run(args, env, options),
    start(args, env, options) {
      if (args[0] !== 'auth' || args[1] !== 'login') return real.start(args, env, options)
      return spawn(process.execPath, ['-e', SCRIPT, FAKE_LOGIN_MARKER], {
        env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['pipe', 'pipe', 'pipe']
      })
    }
  }
}
