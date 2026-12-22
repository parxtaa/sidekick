import { mkdtemp, readFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { bashTool, killRunningCommands } from '../../src/tools/bash';
import { builtinTools } from '../../src/tools/index';
import type { ToolContext } from '../../src/tools/types';

const posix = process.platform !== 'win32';
let root: string;
let ctx: ToolContext;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'sk-bash-'));
  ctx = { root };
});

test.skipIf(!posix)('returns the exit code and combined output', async () => {
  const out = await bashTool.run({ command: 'echo out; echo err 1>&2; exit 3' }, ctx);
  expect(out.startsWith('exit code 3\n')).toBe(true);
  expect(out).toContain('out');
  expect(out).toContain('err');
});

test.skipIf(!posix)('runs in the project folder', async () => {
  expect(await bashTool.run({ command: 'pwd' }, ctx)).toContain(await realpath(root));
});

test.skipIf(!posix)('says (no output) when there is none', async () => {
  expect(await bashTool.run({ command: 'true' }, ctx)).toBe('exit code 0\n(no output)');
});

test.skipIf(!posix)('times out and kills the command', async () => {
  const t0 = Date.now();
  const out = await bashTool.run({ command: 'sleep 30', timeout_seconds: 1 }, ctx);
  expect(out).toMatch(/timed out after 1s/);
  expect(Date.now() - t0).toBeLessThan(5000);
});

test.skipIf(!posix)('timeout also kills background children holding stdout', async () => {
  const t0 = Date.now();
  const out = await bashTool.run({ command: 'sleep 30 & echo $! > child.pid; wait', timeout_seconds: 1 }, ctx);
  expect(out).toMatch(/timed out after 1s/);
  expect(Date.now() - t0).toBeLessThan(5000);
  const pid = Number(await readFile(path.join(root, 'child.pid'), 'utf8'));
  expect(() => process.kill(pid, 0)).toThrow(); // the background child is gone too
});

test.skipIf(!posix)('keeps output printed before a timeout', async () => {
  const out = await bashTool.run({ command: 'echo early; sleep 30', timeout_seconds: 1 }, ctx);
  expect(out).toContain('early');
});

test.skipIf(!posix)('stops when the signal aborts', async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 200);
  const t0 = Date.now();
  const out = await bashTool.run({ command: 'sleep 30' }, { root, signal: ac.signal });
  expect(out).toMatch(/cancelled/);
  expect(Date.now() - t0).toBeLessThan(5000);
});

test('limits timeout_seconds to 1..600', () => {
  expect(bashTool.schema.safeParse({ command: 'x', timeout_seconds: 601 }).success).toBe(false);
  expect(bashTool.schema.safeParse({ command: 'x', timeout_seconds: 0 }).success).toBe(false);
  expect(bashTool.schema.safeParse({ command: 'x', timeout_seconds: 600 }).success).toBe(true);
});

test('bash asks first and summarizes as the command', () => {
  expect(bashTool.risk).toBe('ask');
  expect(bashTool.summarize({ command: 'ls -la' })).toBe('ls -la');
});

test('builtinTools lists the four tools', () => {
  expect(builtinTools().map((t) => t.name)).toEqual(['read_file', 'write_file', 'edit_file', 'bash']);
});

test.skipIf(!posix)('does not pass API keys to commands', async () => {
  const saved = { a: process.env.OPENROUTER_API_KEY, b: process.env.SIDEKICK_API_KEY };
  process.env.OPENROUTER_API_KEY = 'secret-a';
  process.env.SIDEKICK_API_KEY = 'secret-b';
  try {
    const out = await bashTool.run({ command: 'echo "[$OPENROUTER_API_KEY][$SIDEKICK_API_KEY][${HOME:+home}]"' }, ctx);
    expect(out).toContain('[][][home]'); // keys gone, the rest of the environment kept
  } finally {
    for (const [k, v] of [['OPENROUTER_API_KEY', saved.a], ['SIDEKICK_API_KEY', saved.b]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test.skipIf(!posix)('killRunningCommands stops every running command and its children', async () => {
  const running = bashTool.run({ command: 'sleep 30 & echo $! > child.pid; wait' }, ctx);
  await new Promise((r) => setTimeout(r, 300));
  const t0 = Date.now();
  killRunningCommands();
  const out = await running;
  expect(out).toMatch(/cancelled/);
  expect(Date.now() - t0).toBeLessThan(3000);
  const pid = Number(await readFile(path.join(root, 'child.pid'), 'utf8'));
  expect(() => process.kill(pid, 0)).toThrow();
});
