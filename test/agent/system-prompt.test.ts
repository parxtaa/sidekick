import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { buildSystemPrompt, loadProjectNotes } from '../../src/agent/system-prompt';

test('system prompt names the folder, platform and date', () => {
  const p = buildSystemPrompt({ root: '/work/app', platform: 'linux', date: '2026-12-21' });
  expect(p).toContain('/work/app');
  expect(p).toContain('linux');
  expect(p).toContain('2026-12-21');
  expect(p).not.toContain('# Project notes');
});

test('system prompt appends project notes last', () => {
  const p = buildSystemPrompt({ root: '/r', platform: 'linux', date: '2026-12-21', notes: 'Use pnpm' });
  expect(p.endsWith('# Project notes\nUse pnpm')).toBe(true);
});

test('loadProjectNotes prefers SIDEKICK.md over AGENTS.md', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sk-notes-'));
  await writeFile(path.join(root, 'AGENTS.md'), 'agents');
  expect(await loadProjectNotes(root)).toBe('agents');
  await writeFile(path.join(root, 'SIDEKICK.md'), 'sidekick');
  expect(await loadProjectNotes(root)).toBe('sidekick');
});

test('loadProjectNotes returns undefined when neither exists', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sk-notes-'));
  expect(await loadProjectNotes(root)).toBeUndefined();
});
