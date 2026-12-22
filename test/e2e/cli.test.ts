// Runs the built CLI as a user would, against the scripted fake model.
import { execSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, expect, test } from 'vitest';

const repo = path.resolve(__dirname, '../..');
const cli = path.join(repo, 'dist/cli.js');
const script = path.join(repo, 'test/fixtures/scripts/write-hello.json');

beforeAll(() => {
  execSync('npm run build', { cwd: repo, stdio: 'ignore' });
}, 60_000);

function sidekick(args: string[], input: string) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'sk-e2e-'));
  const r = spawnSync('node', [cli, ...args], { cwd, input, encoding: 'utf8', timeout: 20_000, env: { ...process.env, OPENROUTER_API_KEY: '' } });
  return { ...r, cwd, file: (name: string) => path.join(cwd, name) };
}
const scripted = ['--provider', 'scripted', '--script', script];

test('scripted session writes a file after approval', () => {
  const r = sidekick([...scripted, '-p', 'make hello'], 'y\n');
  expect(r.status).toBe(0);
  expect(readFileSync(r.file('hello.txt'), 'utf8')).toBe('hi\n');
  expect(r.stdout).toContain('Done.');
  expect(r.stdout).not.toContain('Allow'); // prompts go to stderr (D-037)
  expect(r.stderr).toContain('Allow write_file: write hello.txt (3 bytes)? [y/N] y\n'); // piped answers are echoed
});

test('denied write leaves no file', () => {
  const r = sidekick([...scripted, '-p', 'make hello'], 'n\n');
  expect(r.status).toBe(0);
  expect(existsSync(r.file('hello.txt'))).toBe(false);
});

test('closed stdin counts as no', () => {
  const r = sidekick([...scripted, '-p', 'make hello'], '');
  expect(r.status).toBe(0);
  expect(existsSync(r.file('hello.txt'))).toBe(false);
});

test('chat mode reads tasks and answers from the same input', () => {
  const r = sidekick(scripted, 'make hello\ny\n');
  expect(r.status).toBe(0);
  expect(readFileSync(r.file('hello.txt'), 'utf8')).toBe('hi\n');
  expect(r.stdout).toContain('Done.');
});

test('the turn limit exits 3', () => {
  const r = sidekick([...scripted, '--max-turns', '1', '-p', 'make hello'], 'y\n');
  expect(r.status).toBe(3);
  expect(r.stderr).toMatch(/turn limit/);
});

test('a provider error exits 1', () => {
  const r = sidekick(['--provider', 'openrouter', '-p', 'x'], '');
  expect(r.status).toBe(1);
  expect(r.stderr).toMatch(/OPENROUTER_API_KEY/);
});

test('bad flag exits 2', () => {
  const r = sidekick(['--nope'], '');
  expect(r.status).toBe(2);
  expect(r.stderr).toMatch(/Usage: sidekick/);
});

test('--help prints usage and exits 0', () => {
  const r = sidekick(['--help'], '');
  expect(r.status).toBe(0);
  expect(r.stdout).toMatch(/Usage: sidekick/);
});

test.skipIf(process.platform === 'win32')('Ctrl+C exits 130 and kills a running command', async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'sk-e2e-'));
  const child = spawn('node', [cli, '--provider', 'scripted', '--script', path.join(repo, 'test/fixtures/scripts/bash-sleep.json'), '-p', 'x'], { cwd });
  child.stdin.write('y\n');
  const pidFile = path.join(cwd, 'child.pid');
  for (let i = 0; i < 100 && !existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 100));
  const code = await new Promise<number | null>((resolve) => {
    child.on('exit', (c) => resolve(c));
    child.kill('SIGINT');
  });
  expect(code).toBe(130);
  const pid = Number(readFileSync(pidFile, 'utf8'));
  await new Promise((r) => setTimeout(r, 100));
  expect(() => process.kill(pid, 0)).toThrow(); // the command's background child is gone too
}, 20_000);
