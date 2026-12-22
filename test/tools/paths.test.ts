import { mkdir, mkdtemp, realpath, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { resolveInProject } from '../../src/tools/paths';
import { ToolError } from '../../src/tools/types';

let root: string;
let realRoot: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'sk-root-'));
  realRoot = await realpath(root); // on macOS /tmp is itself a symlink
});

test('allows relative and absolute paths inside the root', async () => {
  expect(await resolveInProject(root, 'src/a.ts')).toBe(path.join(realRoot, 'src/a.ts'));
  expect(await resolveInProject(root, path.join(root, 'b.txt'))).toBe(path.join(realRoot, 'b.txt'));
  expect(await resolveInProject(root, '.')).toBe(realRoot);
});

test('allows a new file in folders that do not exist yet', async () => {
  expect(await resolveInProject(root, 'new/deep/c.txt')).toBe(path.join(realRoot, 'new/deep/c.txt'));
});

test('refuses paths that escape the root', async () => {
  await expect(resolveInProject(root, '../x')).rejects.toThrow(ToolError);
  await expect(resolveInProject(root, '/etc/passwd')).rejects.toThrow(/outside the project/);
});

test('refuses a sibling folder whose name starts with the root name', async () => {
  await mkdir(root + '-evil');
  await expect(resolveInProject(root, root + '-evil/x')).rejects.toThrow(/outside the project/);
});

test('refuses a symlink that points outside the root', async () => {
  const outside = await mkdtemp(path.join(tmpdir(), 'sk-outside-'));
  await symlink(outside, path.join(root, 'link'));
  await expect(resolveInProject(root, 'link/secret.txt')).rejects.toThrow(/outside the project/);
  await expect(resolveInProject(root, 'link')).rejects.toThrow(/outside the project/);
});

test('allows a symlink that stays inside the root', async () => {
  await mkdir(path.join(root, 'real'));
  await symlink(path.join(root, 'real'), path.join(root, 'alias'));
  expect(await resolveInProject(root, 'alias/f.txt')).toBe(path.join(realRoot, 'real/f.txt'));
});

test('refuses a dangling symlink that points outside the root', async () => {
  const outside = await mkdtemp(path.join(tmpdir(), 'sk-outside-'));
  await symlink(path.join(outside, 'stolen.txt'), path.join(root, 'link')); // target does not exist yet
  await expect(resolveInProject(root, 'link')).rejects.toThrow(/outside the project|symlink/);
  await expect(resolveInProject(root, 'link/x.txt')).rejects.toThrow(/outside the project|symlink/);
});
