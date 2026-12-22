import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { Tool } from './types';

const DEFAULT_TIMEOUT_SECONDS = 120; // D-017

/** Environment variables that hold sidekick's API keys (D-012, D-040). */
export const SECRET_ENV_VARS = ['OPENROUTER_API_KEY', 'SIDEKICK_API_KEY'];

/** The environment for commands: ours, minus our API keys (D-052). A command the
 *  model writes must not be able to print or send them anywhere. */
function commandEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of SECRET_ENV_VARS) delete env[name];
  return env;
}
const posix = process.platform !== 'win32';

const schema = z.object({
  command: z.string().describe('Shell command to run in the project folder'),
  timeout_seconds: z.number().int().min(1).max(600).optional().describe('Default 120, at most 600'),
});

/** Commands still running, so Ctrl+C or exit can stop them (D-055). */
const running = new Set<() => void>();

/** Stop every running command and its children. Used on Ctrl+C and on exit. */
export function killRunningCommands(): void {
  for (const stop of running) stop();
}

export const bashTool: Tool<z.infer<typeof schema>> = {
  name: 'bash',
  description:
    'Run a shell command in the project folder and return its exit code and output (stdout and stderr together). ' +
    'Commands cannot read input, so use non-interactive flags.',
  schema,
  risk: 'ask',
  summarize: (a) => a.command,
  run(args, ctx) {
    const seconds = args.timeout_seconds ?? DEFAULT_TIMEOUT_SECONDS;
    return new Promise((resolve) => {
      // D-028: on POSIX the command gets its own process group, so a timeout
      // can kill it together with any background children it started.
      const child = spawn(args.command, {
        shell: true,
        cwd: ctx.root,
        detached: posix,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: commandEnv(),
      });

      const chunks: Buffer[] = [];
      child.stdout.on('data', (c: Buffer) => chunks.push(c));
      child.stderr.on('data', (c: Buffer) => chunks.push(c));

      let stopped: string | undefined;
      let settled = false;
      const output = () => Buffer.concat(chunks).toString('utf8') || '(no output)';
      const finish = (text: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        running.delete(onAbort);
        ctx.signal?.removeEventListener('abort', onAbort);
        resolve(text);
      };

      const kill = (reason: string) => {
        if (stopped) return;
        stopped = reason;
        try {
          if (posix && child.pid) process.kill(-child.pid, 'SIGKILL');
          else child.kill();
        } catch {
          // already gone
        }
        // If something escaped the group and still holds the pipe, don't wait forever.
        setTimeout(() => finish(`${stopped}\n${output()}`), 2000).unref();
      };

      const timer = setTimeout(() => kill(`timed out after ${seconds}s`), seconds * 1000);
      const onAbort = () => kill('cancelled');
      running.add(onAbort);
      if (ctx.signal?.aborted) onAbort();
      else ctx.signal?.addEventListener('abort', onAbort, { once: true });

      child.on('error', (err) => finish(`failed to start: ${err.message}`));
      child.on('close', (code) => {
        if (stopped) finish(`${stopped}\n${output()}`);
        else finish(`exit code ${code ?? 'unknown'}\n${output()}`);
      });
    });
  },
};
