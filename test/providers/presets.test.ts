import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { OpenAICompatProvider } from '../../src/providers/openai-compat';
import { DEFAULT_OPENROUTER_MODEL, resolveProvider } from '../../src/providers/presets';
import { ScriptedProvider } from '../../src/providers/scripted';

test('openrouter needs OPENROUTER_API_KEY', async () => {
  await expect(resolveProvider({ provider: 'openrouter', env: {} })).rejects.toThrow(/OPENROUTER_API_KEY/);
});

test('openrouter defaults the model', async () => {
  const r = await resolveProvider({ provider: 'openrouter', env: { OPENROUTER_API_KEY: 'k' } });
  expect(r.model).toBe(DEFAULT_OPENROUTER_MODEL);
  expect(r.provider).toBeInstanceOf(OpenAICompatProvider);
});

test('--model overrides the default', async () => {
  const r = await resolveProvider({ provider: 'openrouter', model: 'x/y', env: { OPENROUTER_API_KEY: 'k' } });
  expect(r.model).toBe('x/y');
});

test('ollama needs --model', async () => {
  await expect(resolveProvider({ provider: 'ollama', env: {} })).rejects.toThrow(/ollama list/);
  const r = await resolveProvider({ provider: 'ollama', model: 'qwen', env: {} });
  expect(r.model).toBe('qwen');
});

test('custom needs --base-url and --model', async () => {
  await expect(resolveProvider({ provider: 'custom', model: 'm', env: {} })).rejects.toThrow(/--base-url/);
  await expect(resolveProvider({ provider: 'custom', baseUrl: 'http://h/v1', env: {} })).rejects.toThrow(/--model/);
});

test('scripted needs --script', async () => {
  await expect(resolveProvider({ provider: 'scripted', env: {} })).rejects.toThrow(/--script/);
  const dir = await mkdtemp(path.join(tmpdir(), 'sk-'));
  const file = path.join(dir, 's.json');
  await writeFile(file, '{"turns":[]}');
  const r = await resolveProvider({ provider: 'scripted', script: file, env: {} });
  expect(r.provider).toBeInstanceOf(ScriptedProvider);
  expect(r.model).toBe('scripted');
});
